import { type Change, type Database, hashBlob, type Hlc, isTableName, parseHlc } from '@uninote/core';
import type { Drive, DriveFile } from './drive';
import { SyncError } from './errors';
import { FORMAT, newNonce, pack, type RecordFile, UnreadableFileError, unpack } from './format';
import { freshState, type OwnFile, type State } from './state';

/**
 * Records, in Drive's hidden app folder.
 *
 * Each device writes files that only it writes, and never changes one: it adds a `log` file for each
 * batch of changes, and now and then a `snapshot` of everything that replaces its older files. Every
 * device reads all the files of all the others. Nothing here ever deletes a record on this device.
 */

export interface RecordsOptions {
  db: Database;
  drive: Drive;
  now: () => number;
  /** How long this device's files must be missing before they are sent again. */
  missingGrace: number;
  /** Replace the change files with a snapshot once there are this many. */
  compactAfter: number;
  save: (state: State) => Promise<void>;
}

export interface PullResult {
  applied: number;
  conflicts: number;
  /** Files that could not be read. They are left alone and tried again next time. */
  unreadable: number;
  /** Something in Drive needs a newer version of the app. It is kept for after the update. */
  needsUpdate: boolean;
  /** Check again soon: a file changed while we were reading, or our own have just gone missing. */
  again: boolean;
}

const KIND = 'uninote';
const MONTH = 30 * 24 * 3600_000;
const HISTORY = 100;
const BATCH = 2000;
const COMPACT_BYTES = 256 * 1024;

const props = (f: DriveFile) => f.appProperties ?? {};
const isRecords = (f: DriveFile) => props(f)[KIND] === 'records';
const isErased = (f: DriveFile) => props(f)[KIND] === 'erased';
const oldestFirst = (a: DriveFile, b: DriveFile) => ((a.createdTime ?? '') < (b.createdTime ?? '') ? -1 : (a.createdTime ?? '') > (b.createdTime ?? '') ? 1 : a.id < b.id ? -1 : 1);

/** The latest stamp made by `deviceId` in some changes. */
function lastOwn(changes: readonly Change[], deviceId: string): Hlc | null {
  let last: Hlc | null = null;
  for (const { at } of changes) if (parseHlc(at).deviceId === deviceId && (!last || at > last)) last = at;
  return last;
}

export class Records {
  private readonly o: RecordsOptions;
  constructor(options: RecordsOptions) {
    this.o = options;
  }

  /** Take in what other devices have written. */
  async pull(state: State): Promise<PullResult> {
    const { db, drive, now } = this.o;
    const result: PullResult = { applied: 0, conflicts: 0, unreadable: 0, needsUpdate: false, again: false };
    if (db.schema > state.schema) {
      // An app update may know tables that were skipped before, so read everything once more.
      state.seen = {};
      state.schema = db.schema;
    }
    const listing = await drive.list('appDataFolder');
    await this.checkErased(state, listing);
    const files = listing.filter(isRecords).sort(oldestFirst);

    const known = new Set([...state.history.map((h) => h.id), ...state.own.map((f) => f.id), ...state.discard, ...(state.outbox ? [state.outbox.id] : [])]);
    const copies = files.filter((f) => props(f).writer === db.deviceId && !known.has(f.id));
    if (copies.length) await this.partFromCopy(state, copies, known);

    await this.checkMissing(state, files, result);

    const listed = new Set(files.map((f) => f.id));
    const at = now();
    for (const id of Object.keys(state.seen)) {
      if (listed.has(id)) state.seen[id] = at;
      else if (at - state.seen[id]! > MONTH) delete state.seen[id];
    }

    const changes: Change[] = [];
    const merged: string[] = [];
    for (const file of files) {
      if (props(file).writer === db.deviceId || known.has(file.id) || state.seen[file.id] !== undefined) continue;
      if (Number(props(file).format ?? 1) > FORMAT) {
        result.needsUpdate = true;
        continue;
      }
      let contents: RecordFile;
      try {
        contents = await unpack(await drive.download(file.id, Number(file.size ?? 0)));
      } catch (error) {
        if (error instanceof SyncError) throw error;
        // Replaced by a snapshot since we listed it: the next listing has that instead.
        if (!(error instanceof UnreadableFileError) && !(await drive.get(file.id))) result.again = true;
        else result.unreadable++;
        continue;
      }
      if (contents.schema > db.schema) result.needsUpdate ||= unknownIn(contents);
      if (contents.kind === 'snapshot') {
        const done = await db.applySnapshot({ tables: contents.tables });
        result.applied += done.applied;
        result.conflicts += done.conflicts.length;
        state.seen[file.id] = at;
        await this.o.save(state);
      } else {
        // Kept until the end and merged together, so that half-typed drafts do not become copies.
        changes.push(...contents.changes);
        merged.push(file.id);
      }
    }
    if (changes.length) {
      const done = await db.applyChanges(changes);
      result.applied += done.applied;
      result.conflicts += done.conflicts.length;
    }
    for (const id of merged) state.seen[id] = at;
    await this.o.save(state);
    return result;
  }

  /** Send what this device has changed. */
  async push(state: State): Promise<void> {
    const { db, drive } = this.o;
    for (;;) {
      if (!state.outbox) {
        const kind = state.snapshotDue || !state.own.some((f) => f.kind === 'snapshot') || this.crowded(state) ? 'snapshot' : 'log';
        const waiting = await db.log.since(state.pushed, BATCH);
        if (kind === 'log' && !waiting.length) break;
        const to = kind === 'log' ? waiting.at(-1)!.seq : (await db.log.snapshot()).seq;
        // Saved before sending. If the answer is lost, the same id is used again and Drive says it exists.
        state.outbox = { id: await drive.newId('appDataFolder'), nonce: newNonce(), kind, from: state.pushed, to };
        await this.o.save(state);
      }
      await this.send(state);
    }
    await this.tidy(state);
  }

  /** Whether anything here is not in Drive yet. */
  async waiting(state: State): Promise<boolean> {
    return state.snapshotDue || !!state.outbox || (await this.o.db.log.since(state.pushed, 1)).length > 0;
  }

  private crowded(state: State): boolean {
    const logs = state.own.filter((f) => f.kind === 'log');
    const bytes = logs.reduce((sum, f) => sum + f.bytes, 0);
    const snapshot = state.own.find((f) => f.kind === 'snapshot')?.bytes ?? 0;
    return logs.length >= this.o.compactAfter || bytes > Math.max(COMPACT_BYTES, snapshot);
  }

  private async send(state: State): Promise<void> {
    const { db, drive } = this.o;
    const { id, nonce, kind, from, to } = state.outbox!;
    const header = { format: FORMAT, writer: db.deviceId, schema: db.schema, history: state.history.slice(-HISTORY) };
    const before = state.history.at(-1)?.last ?? null;
    let contents: RecordFile;
    if (kind === 'log') {
      const changes = (await db.log.since(from)).filter((c) => c.seq <= to);
      contents = { ...header, kind, to, last: lastOwn(changes, db.deviceId) ?? before, changes: changes.map(({ seq: _, ...change }) => change) };
    } else {
      const snapshot = await db.log.snapshot();
      // Every stamp this device has made is at or below its clock.
      const last = snapshot.clock ? `${snapshot.clock.slice(0, 15)}${db.deviceId}` : before;
      contents = { ...header, kind, to: snapshot.seq, last, tables: snapshot.tables };
    }
    const body = await pack(contents);
    const sum = (await hashBlob(body)).slice(0, 32);
    const made = await drive.upload(
      {
        id, parents: ['appDataFolder'], name: `${kind}-${db.deviceId}-${to}.json.gz`, mimeType: 'application/gzip',
        appProperties: { [KIND]: 'records', kind, writer: db.deviceId, nonce, sum, format: String(FORMAT) },
      },
      body,
    );
    if (props(made).nonce !== nonce || props(made).sum !== sum) {
      // The id was used already, for other contents. Perhaps by a copy of this device that was made
      // halfway through an upload. Never count what we have as sent: the next sync sorts it out.
      state.outbox = null;
      await this.o.save(state);
      throw new SyncError('busy', 'Another copy of this device is syncing');
    }
    const file: OwnFile = { id, kind, to, bytes: Number(made.size ?? body.size) };
    if (kind === 'snapshot') {
      state.discard.push(...state.own.map((f) => f.id));
      state.own = [file];
      state.snapshotDue = false;
      for (const old of state.reread) delete state.seen[old];
      state.reread = [];
    } else {
      state.own.push(file);
    }
    state.history = [...state.history, { id, last: contents.last }].slice(-HISTORY);
    state.pushed = Math.max(state.pushed, to);
    state.outbox = null;
    await this.o.save(state);
  }

  /** Remove files that a snapshot has replaced, once Drive confirms it has the snapshot. */
  private async tidy(state: State): Promise<void> {
    if (!state.discard.length) return;
    const snapshot = state.own.find((f) => f.kind === 'snapshot');
    if (!snapshot || !(await this.o.drive.get(snapshot.id))) return;
    await this.o.db.log.trim(snapshot.to);
    while (state.discard.length) {
      await this.o.drive.delete(state.discard[0]!);
      state.discard.shift();
      await this.o.save(state);
    }
  }

  /**
   * Files in Drive say they are from this device, but it never wrote them. So this library is a copy:
   * a restored backup, or a cloned computer. Become a new device, starting where the two parted.
   */
  private async partFromCopy(state: State, copies: DriveFile[], known: ReadonlySet<string>): Promise<void> {
    const { db, drive, now } = this.o;
    const shared = new Set<string>();
    for (const file of copies) {
      try {
        for (const { id } of (await unpack(await drive.download(file.id, Number(file.size ?? 0)))).history) shared.add(id);
      } catch (error) {
        if (error instanceof SyncError) throw error;
      }
    }
    // The other copy's list also holds files from after the split. Only what both know was written before it.
    const common = state.history.filter((h) => shared.has(h.id)).at(-1);
    await db.log.changeDevice(common?.last ?? null);
    const seen = { ...state.seen };
    // Reading our own earlier files back now would undo the new stamps before anyone else has them.
    const reread = [...known].filter((id) => seen[id] === undefined);
    for (const id of reread) seen[id] = now();
    Object.assign(state, freshState(state.account), { seen, reread, schema: state.schema, erased: state.erased, lastSyncedAt: state.lastSyncedAt });
    await this.o.save(state);
  }

  /** Our files can vanish when someone clears the app's hidden data in Drive. Then everything is sent again. */
  private async checkMissing(state: State, files: DriveFile[], result: PullResult): Promise<void> {
    const listed = new Set(files.map((f) => f.id));
    let missing = false;
    for (const own of state.own) if (!listed.has(own.id) && !(await this.o.drive.get(own.id))) missing = true;
    if (!missing) {
      state.missingSince = null;
      return;
    }
    state.missingSince ??= this.o.now();
    // Wait a little first. If they were erased on purpose from another device, the note saying so may not show yet.
    if (this.o.now() - state.missingSince < this.o.missingGrace) {
      result.again = true;
      return;
    }
    Object.assign(state, { own: [], outbox: null, snapshotDue: true, missingSince: null });
  }

  private async checkErased(state: State, listing: DriveFile[]): Promise<void> {
    const marker = listing.filter(isErased).sort(oldestFirst).at(-1);
    if (!marker || marker.id === state.erased) return;
    const synced = state.own.length > 0 || state.lastSyncedAt !== null || !!state.outbox;
    if (synced) {
      const ours = [...state.own.map((f) => f.id), ...state.discard, ...(state.outbox ? [state.outbox.id] : [])];
      state.blockedBy = marker.id;
      await this.o.save(state);
      // Anything we sent while the other device was erasing goes too, because that was the wish.
      for (const id of ours) await this.o.drive.delete(id);
      throw new SyncError('erased', 'Everything was deleted from Drive on another device');
    }
    state.erased = marker.id;
  }

  /** Delete every hidden file, and leave a note so that other devices do not put them back. */
  async eraseAll(state: State): Promise<void> {
    const { drive } = this.o;
    const id = await drive.newId('appDataFolder');
    await drive.upload(
      { id, parents: ['appDataFolder'], name: 'erased.json', mimeType: 'application/json', appProperties: { [KIND]: 'erased' } },
      new Blob(['{}']),
    );
    const ours = [...state.own.map((f) => f.id), ...state.discard, ...(state.outbox ? [state.outbox.id] : [])];
    for (const file of new Set([...ours, ...(await drive.list('appDataFolder')).map((f) => f.id)])) if (file !== id) await drive.delete(file);
    Object.assign(state, freshState(state.account), { blockedBy: id });
    await this.o.save(state);
  }
}

function unknownIn(file: RecordFile): boolean {
  const names = file.kind === 'log' ? file.changes.map((c) => c.table as string) : Object.keys(file.tables);
  return names.some((n) => !isTableName(n));
}
