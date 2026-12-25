import type { Database, DesktopV1, DesktopV1Library, DesktopV1Result, FileStore } from '@uninote/core';
import { keepStorage } from '../../../app/storage';
import { fileSize } from '../../viewer/format';
import { setBusy } from '../busy';
import { readDesktopFile } from '../files';
import { type Choices, importV1, isFull, type Preview, preview, type Report, V1_AREA } from './run';

/**
 * One import at a time, kept outside React so that it carries on while the student does something else. If the app
 * closes halfway, `unfinished` says so the next time, and it starts again from the first thing that is missing.
 */
export type V1State =
  | { phase: 'idle' }
  | { phase: 'looking' }
  | { phase: 'none'; reason: Extract<DesktopV1Result, { ok: false }>['reason'] }
  | { phase: 'found'; found: DesktopV1Library; preview: Preview; tooLarge: string | null }
  | { phase: 'running'; done: number; total: number; name: string }
  | { phase: 'stopped'; found: DesktopV1Library; preview: Preview; why: 'full' | 'failed' | 'student' }
  | { phase: 'done'; report: Report };

interface Unfinished {
  choices: Choices;
  /** Chosen by hand, so it cannot be found again without asking. */
  picked: boolean;
}

export class V1Import {
  private state: V1State = { phase: 'idle' };
  private readonly listeners = new Set<() => void>();
  private readonly db: Database;
  private readonly files: FileStore;
  private stopper: AbortController | null = null;
  private picked = false;
  constructor(db: Database, files: FileStore) {
    this.db = db;
    this.files = files;
  }

  get = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  private set(state: V1State) {
    this.state = state;
    for (const listener of this.listeners) listener();
  }

  unfinished = () => this.db.local.get<Unfinished>(V1_AREA, 'unfinished');
  forget = () => this.db.local.remove(V1_AREA, 'unfinished');

  async find(how: keyof DesktopV1) {
    if (this.state.phase === 'running' || this.state.phase === 'looking') return;
    const before = this.state;
    this.set({ phase: 'looking' });
    try {
      const result = await window.uninote!.v1[how]();
      if (!result.ok) return this.set(result.reason === 'cancelled' ? before : { phase: 'none', reason: result.reason });
      this.picked = how === 'pick';
      const about = preview(result.found);
      const { quota, usage } = (await navigator.storage?.estimate?.().catch(() => undefined)) ?? {};
      const space = quota && usage !== undefined ? quota - usage : Infinity;
      this.set({ phase: 'found', found: result.found, preview: about, tooLarge: about.counts.bytes > space ? `It needs ${fileSize(about.counts.bytes)}, and there is ${fileSize(space)} free for UniNote.` : null });
    } catch (error) {
      console.warn(error);
      this.set({ phase: 'none', reason: 'unreadable' });
    }
  }

  async start(choices: Choices) {
    const { state } = this;
    if (state.phase !== 'found' && state.phase !== 'stopped') return;
    const { found, preview: about } = state;
    const stopper = (this.stopper = new AbortController());
    this.set({ phase: 'running', done: 0, total: 1, name: '' });
    const bridge = window.uninote!;
    setBusy('importing', true);
    try {
      await this.db.local.set(V1_AREA, 'unfinished', { choices, picked: this.picked } satisfies Unfinished);
      void keepStorage();
      const report = await importV1(this.db, this.files, found, choices, {
        signal: stopper.signal, load: (file) => readDesktopFile(bridge.files, file, stopper.signal),
        onProgress: (done, total, name) => this.set({ phase: 'running', done, total, name }),
      });
      await this.forget();
      this.set({ phase: 'done', report });
    } catch (error) {
      if (!stopper.signal.aborted) console.warn(error);
      this.set({ phase: 'stopped', found, preview: about, why: stopper.signal.aborted ? 'student' : isFull(error) ? 'full' : 'failed' });
    } finally {
      this.stopper = null;
      setBusy('importing', false);
    }
  }
  stop() {
    this.stopper?.abort();
  }
  reset() {
    if (this.state.phase !== 'running') this.set({ phase: 'idle' });
  }
}

let current: V1Import | undefined;
let of: Database | undefined;
export function v1Import(db: Database, files: FileStore): V1Import {
  if (!current || of !== db) current = new V1Import(db, files);
  of = db;
  return current;
}
