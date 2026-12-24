import type { Database, FileStore } from '@uninote/core';
import { Drive, type DriveOptions, type Quota, type TokenSource } from './drive';
import { passes, problemOf, SyncError, type SyncProblem } from './errors';
import { type Wanted, VisibleFiles, wantedFiles } from './files';
import { Records } from './records';
import { freshState, keepsOffline, readState, type State, writeState } from './state';

export type SyncState =
  | { status: 'off' }
  /** `waiting`: something here is not in Drive yet. */
  | { status: 'idle'; lastSyncedAt: number | null; waiting: boolean; notes: SyncNotes }
  | { status: 'syncing'; lastSyncedAt: number | null; done: number; total: number | null }
  | { status: 'offline'; lastSyncedAt: number | null; waiting: boolean }
  /** The student has to do something when `passes` is false. */
  | { status: 'error'; problem: SyncProblem; passes: boolean; lastSyncedAt: number | null; waiting: boolean };

/** Things worth saying after a sync that worked. */
export interface SyncNotes {
  /** Another device uses a newer version. Its new kinds of data arrive after an update. */
  needsUpdate: boolean;
  /** Files that could not be sent this time. */
  failedFiles: number;
  /** Files that neither this device nor Drive has yet. */
  filesElsewhere: number;
  /** Damaged sync files that were skipped. */
  unreadable: number;
}

export interface SyncOptions {
  db: Database;
  files: FileStore;
  tokens: TokenSource;
  accountId: string;
  /** Tests and local development only. */
  drive?: Omit<DriveOptions, 'tokens' | 'accountId' | 'signal'>;
  now?: () => number;
  isOnline?: () => boolean;
  /** Runs one sync at a time across every tab that has this library open. */
  lock?: <R>(work: () => Promise<R>) => Promise<R>;
  /** Milliseconds. Shorter in tests. */
  timing?: Partial<Timing>;
  compactAfter?: number;
  /** Smaller snapshot parts, for tests. */
  partScale?: number;
}

interface Timing {
  /** After typing stops, before sending. */
  settle: number;
  /** Between looks at Drive while the app is open and visible. */
  poll: number;
  /** Between full checks of the visible folder when nothing changed here. */
  filesEvery: number;
  missingGrace: number;
  partGrace: number;
  binAfter: number;
}
const TIMING: Timing = { settle: 4000, poll: 60_000, filesEvery: 15 * 60_000, missingGrace: 45_000, partGrace: 10 * 60_000, binAfter: 10 * 60_000 };
/** Waits between automatic tries after a failure. */
const RETRY = [15_000, 60_000, 5 * 60_000, 15 * 60_000];

export interface Usage extends Quota {
  /** Bytes in the hidden folder and in the visible one. */
  records: number;
  files: number;
}

export interface SyncEngine {
  readonly state: SyncState;
  onState(listener: (state: SyncState) => void): () => void;
  /** Sync now, then keep syncing after changes and on a timer. */
  start(): void;
  /** Push and pull now. Resolves when finished; failures show up in `state`, never as lost data. */
  syncNow(options?: { full?: boolean }): Promise<SyncState>;
  /** Look for changes when the app comes back into view or online. */
  wake(): void;
  /** Download a file's contents if they are only in Drive. Throws a `SyncError`. */
  fetchFile(hash: string): Promise<Blob>;
  usage(): Promise<Usage>;
  /** Whether Drive already holds notes from another device. */
  hasRemoteData(): Promise<boolean>;
  /** Delete the app's hidden data for good and move the visible folder to the bin. Sync is then off everywhere. */
  eraseDrive(): Promise<void>;
  /** After an erase: put this device's notes back in Drive. */
  resume(): Promise<void>;
  stop(): void;
}

function defaultLock(name: string) {
  return async <R>(work: () => Promise<R>): Promise<R> => {
    const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
    return locks ? ((await locks.request(name, work)) as R) : work();
  };
}

export function createSyncEngine(options: SyncOptions): SyncEngine {
  const { db, files, tokens, accountId, now = Date.now, compactAfter = 20, partScale = 1 } = options;
  const isOnline = options.isOnline ?? (() => typeof navigator === 'undefined' || navigator.onLine !== false);
  const timing = { ...TIMING, ...options.timing };
  const lock = options.lock ?? defaultLock(`uninote-sync:${db.idb.name}`);
  const stopping = new AbortController();
  const drive = new Drive({ ...options.drive, tokens, accountId, signal: stopping.signal });
  const save = (s: State) => writeState(db, s);
  const records = new Records({ db, drive, now, missingGrace: timing.missingGrace, partGrace: timing.partGrace, partScale, compactAfter, save });
  const visible = new VisibleFiles({
    db, drive, files, now, binAfter: timing.binAfter,
    onProgress: (done, total) => state.status === 'syncing' && show({ ...state, done, total }),
  });

  let state: SyncState = { status: 'idle', lastSyncedAt: null, waiting: false, notes: { needsUpdate: false, failedFiles: 0, filesElsewhere: 0, unreadable: 0 } };
  const listeners = new Set<(s: SyncState) => void>();
  const show = (next: SyncState) => {
    state = next;
    for (const listener of [...listeners]) listener(next);
  };

  let running: Promise<SyncState> | null = null;
  let runAgain = false;
  let wantFull = false;
  let failures = 0;
  let filesBytes = 0;
  let notes: SyncNotes = { needsUpdate: false, failedFiles: 0, filesElsewhere: 0, unreadable: 0 };
  let started = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let due = Infinity;

  /** Only ever moves the next sync earlier. */
  const schedule = (ms: number) => {
    if (!started || stopping.signal.aborted) return;
    const at = Date.now() + ms;
    if (at >= due) return;
    clearTimeout(timer);
    due = at;
    timer = setTimeout(() => {
      due = Infinity;
      void syncNow();
    }, ms);
  };

  /** This library must belong to the account signed in. Checked inside the lock, on what is stored now. */
  const load = async (): Promise<State> => {
    const saved = await readState(db);
    if (saved.account !== accountId) throw new SyncError('account', 'These notes belong to a different account');
    if (saved.blockedBy) throw new SyncError('erased', 'Drive was erased');
    return saved;
  };

  const once = async (full: boolean): Promise<{ again: boolean; soon: boolean }> => {
    const s = await load();
    const pulled = await records.pull(s);
    await records.push(s);
    notes = { ...notes, needsUpdate: pulled.needsUpdate, unreadable: pulled.unreadable };

    const wanted = await wantedFiles(db, now(), timing.binAfter);
    const offline = await keepsOffline(db);
    const plan = await describe(db, wanted, offline);
    // Checking every file is slow, so only when something here changed, or now and then.
    let later = wanted.later;
    if (full || plan !== s.filesDone || now() - s.filesAt >= timing.filesEvery) {
      const complete = !pulled.unreadable && !pulled.again;
      const result = await visible.sync(wanted, { keepOffline: offline, mayBin: complete });
      later ||= result.later;
      filesBytes = result.bytes;
      notes = { ...notes, failedFiles: result.failed, filesElsewhere: result.elsewhere };
      s.filesDone = result.failed ? null : await describe(db, wanted, offline);
      s.filesAt = now();
      await records.push(s);
    }
    s.lastSyncedAt = now();
    await save(s);
    return { again: pulled.again, soon: later };
  };

  const runOnce = async (): Promise<SyncState> => {
    const full = wantFull;
    wantFull = false;
    const saved = await readState(db);
    const last = { lastSyncedAt: saved.lastSyncedAt };
    if (!isOnline()) return finish(new SyncError('offline', 'No network'), last);
    show({ status: 'syncing', ...last, done: 0, total: null });
    try {
      const { again, soon } = await lock(() => once(full));
      failures = 0;
      const after = await readState(db);
      show({ status: 'idle', lastSyncedAt: after.lastSyncedAt, waiting: await records.waiting(after), notes });
      schedule(again ? Math.min(timing.missingGrace, timing.poll) + 1000 : soon ? timing.binAfter + 1000 : timing.poll);
      return state;
    } catch (error) {
      return finish(error, last);
    }
  };

  const finish = async (error: unknown, last: { lastSyncedAt: number | null }): Promise<SyncState> => {
    if (stopping.signal.aborted) {
      show({ status: 'off' });
      return state;
    }
    const problem = problemOf(error);
    // Only the kind of error: messages from elsewhere could hold an address.
    if (problem === 'other') console.warn('Sync stopped:', error instanceof Error ? `${error.name} ${error.message}` : 'unknown');
    const after = await readState(db);
    const waiting = await records.waiting(after);
    if (problem === 'offline') show({ status: 'offline', ...last, waiting });
    else show({ status: 'error', problem, passes: passes(problem), ...last, waiting });
    if (passes(problem)) {
      const asked = error instanceof SyncError ? (error.retryAfter ?? 0) : 0;
      schedule(Math.max(asked, RETRY[Math.min(failures++, RETRY.length - 1)]!));
    }
    return state;
  };

  const syncNow = async ({ full = false }: { full?: boolean } = {}): Promise<SyncState> => {
    if (stopping.signal.aborted) return state;
    wantFull ||= full;
    if (running) {
      // Something changed while a sync was under way: go round once more when it ends.
      runAgain = true;
      return running;
    }
    clearTimeout(timer);
    due = Infinity;
    running = (async () => {
      let result: SyncState;
      do {
        runAgain = false;
        result = await runOnce();
      } while (runAgain && result.status === 'idle' && !stopping.signal.aborted);
      return result;
    })();
    try {
      return await running;
    } finally {
      running = null;
    }
  };

  const stopWatching = db.onChange(() => {
    if (!started || state.status === 'error' && !state.passes) return;
    // Sync's own writes land here too. Only changes made on this device are in the log.
    void (async () => {
      if (await records.waiting(await readState(db))) schedule(timing.settle);
    })().catch(() => undefined);
  });

  return {
    get state() {
      return state;
    },
    onState(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      started = true;
      void syncNow();
    },
    syncNow,
    wake() {
      if (!started || (state.status === 'error' && !state.passes)) return;
      failures = 0;
      schedule(500);
    },
    fetchFile: (hash) => visible.fetch(hash),
    async usage() {
      const [quota, hidden] = await Promise.all([drive.quota(), drive.list('appDataFolder')]);
      let shown = filesBytes;
      if (!shown) shown = (await drive.list('drive')).reduce((sum, f) => sum + (f.trashed ? 0 : Number(f.size ?? 0)), 0);
      return { ...quota, records: hidden.reduce((sum, f) => sum + Number(f.size ?? 0), 0), files: shown };
    },
    hasRemoteData: async () => (await drive.list('appDataFolder')).some((f) => f.appProperties?.uninote === 'records'),
    async eraseDrive() {
      await lock(async () => {
        const s = await readState(db);
        if (s.account !== accountId) throw new SyncError('account', 'These notes belong to a different account');
        await records.eraseAll(s);
        await visible.binAll();
      });
      filesBytes = 0;
      show({ status: 'error', problem: 'erased', passes: false, lastSyncedAt: null, waiting: true });
    },
    async resume() {
      await lock(async () => {
        const s = await readState(db);
        await save({ ...freshState(s.account), erased: s.blockedBy ?? s.erased });
      });
      wantFull = true;
      await syncNow();
    },
    stop() {
      stopping.abort();
      clearTimeout(timer);
      stopWatching();
      show({ status: 'off' });
      listeners.clear();
    },
  };
}

/** Changes when something about the visible files needs doing. */
async function describe(db: Database, wanted: Wanted, offline: boolean): Promise<string> {
  const papers = (await db.papers.list()).map((p) => [p.id, p.name]).sort();
  const inDrive = (await db.files.list({ deleted: 'include' })).filter((f) => !f.driveId).map((f) => f.id).sort();
  const text = JSON.stringify([offline, papers, inDrive, [...wanted.place].sort(([a], [b]) => (a < b ? -1 : 1)), [...wanted.gone].sort()]);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Ties a library to a Google account, so that nobody else's sign-in can ever sync it. */
export async function linkAccount(db: Database, accountId: string): Promise<void> {
  const saved = await readState(db);
  if (saved.account === accountId) return;
  if (saved.account) throw new SyncError('account', 'These notes belong to a different account');
  await writeState(db, freshState(accountId));
}

/** Copies everything in one library into another. Used when someone adds notes made before they signed in. */
export async function mergeLibraries(from: { db: Database; files: FileStore }, to: { db: Database; files: FileStore }): Promise<void> {
  for (const file of await from.db.files.list()) {
    const blob = await from.files.read(file);
    if (blob) await to.files.receive(file.id, blob);
  }
  for (const table of from.db.log.tables()) {
    for (let after: string | null = null; ; ) {
      const page = await from.db.log.page(table, after, 100);
      if (!page.length) break;
      await to.db.applySnapshot({ tables: { [table]: page } });
      after = page.at(-1)!.id;
    }
  }
  // Merged records are not in this device's log, so send everything.
  await writeState(to.db, { ...(await readState(to.db)), snapshotDue: true });
}
