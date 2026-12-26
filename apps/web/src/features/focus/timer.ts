import { type Database, newId } from '@uninote/core';

/**
 * A focus session is a start, a length and the pauses, and nothing counts down. What is left is worked out from
 * the clock each time, so sleep, a background tab or a reload cannot make it wrong.
 */
export interface Timer {
  id: string;
  kind: 'focus' | 'break';
  minutes: number;
  startedAt: number;
  /** When the current pause began. */
  pausedAt: number | null;
  /** Pauses that are over, in milliseconds. */
  pausedFor: number;
  paperId: string | null;
  taskId: string | null;
}
export interface Finished {
  id: string;
  kind: Timer['kind'];
  minutes: number;
  paperId: string | null;
  taskId: string | null;
  endedAt: number;
}

const MINUTE = 60_000;
const length = (t: Timer) => t.minutes * MINUTE;
/** Never less than nothing, even when the device's clock was moved back. */
export const elapsed = (t: Timer, now: number) => Math.min(length(t), Math.max(0, (t.pausedAt ?? now) - t.startedAt - t.pausedFor));
export const left = (t: Timer, now: number) => length(t) - elapsed(t, now);
/** When it ends if it is not paused again. */
export const endsAt = (t: Timer) => t.startedAt + t.pausedFor + length(t);

/** `24:59`. Rounded up, so it shows 25:00 at the start and 0:00 only at the end. */
export function clockFace(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), seconds % 60];
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s).padStart(2, '0')}`;
}

export interface FocusView {
  /** Undefined until it has been read. */
  timer: Timer | null | undefined;
  finished: Finished | null;
}

export class FocusService {
  private view: FocusView = { timer: undefined, finished: null };
  private readonly listeners = new Set<() => void>();
  private readonly endings = new Set<(finished: Finished) => void>();
  private readonly db: Database;
  private readonly now: () => number;
  private readonly channel: BroadcastChannel | null;
  private wake: ReturnType<typeof setTimeout> | undefined;

  constructor(db: Database, now: () => number = Date.now) {
    this.db = db;
    this.now = now;
    this.channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(`uninote-focus:${db.idb.name}`);
    if (this.channel) this.channel.onmessage = () => void this.read();
    (this.channel as { unref?: () => void } | null)?.unref?.();
    void this.read();
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => void this.check());
      addEventListener('focus', () => void this.check());
    }
  }

  get = () => this.view;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  /** Called in every window when a session runs to its end there. */
  onEnd = (listener: (finished: Finished) => void) => {
    this.endings.add(listener);
    return () => void this.endings.delete(listener);
  };

  private set(view: Partial<FocusView>) {
    this.view = { ...this.view, ...view };
    for (const l of this.listeners) l();
  }

  private async read() {
    const timer = (await this.db.local.get<Timer>('focus', 'running')) ?? null;
    this.set({ timer, ...(timer ? { finished: null } : {}) });
    await this.check();
  }

  private async keep(timer: Timer | null, finished: Finished | null = null) {
    this.set({ timer, finished });
    if (timer) await this.db.local.set('focus', 'running', timer);
    else await this.db.local.remove('focus', 'running');
    this.channel?.postMessage('changed');
    this.sleepUntilEnd();
  }

  private sleepUntilEnd() {
    clearTimeout(this.wake);
    const { timer } = this.view;
    // Browsers may run this late, or not while asleep. `check` works from the clock, so that does no harm.
    if (timer && !timer.pausedAt) this.wake = setTimeout(() => void this.check(), Math.min(left(timer, this.now()) + 50, 2 ** 31 - 1));
  }

  /** Ends the session if its time is up, whenever that turns out to be. */
  async check() {
    const { timer } = this.view;
    if (timer && !timer.pausedAt && left(timer, this.now()) <= 0) await this.end(timer, timer.minutes, endsAt(timer));
    else this.sleepUntilEnd();
  }

  private async end(timer: Timer, minutes: number, endedAt: number) {
    const finished: Finished = { id: timer.id, kind: timer.kind, minutes, paperId: timer.paperId, taskId: timer.taskId, endedAt };
    // At once, so that nothing ends it a second time in this window.
    this.set({ timer: null, finished });
    if (timer.kind === 'focus') {
      await this.db.write(async (tx) => {
        // Two windows may both notice the end. The id is the same, so there is one record.
        if (await tx.focusSessions.get(timer.id, { deleted: 'include' })) return;
        await tx.focusSessions.create({ id: timer.id, paperId: timer.paperId, taskId: timer.taskId, startedAt: timer.startedAt, minutes });
      });
    }
    if ((await this.db.local.get<Timer>('focus', 'running'))?.id === timer.id) await this.keep(null, finished);
    for (const l of this.endings) l(finished);
  }

  start = (values: Pick<Timer, 'minutes' | 'paperId' | 'taskId'> & { kind?: Timer['kind'] }) =>
    this.keep({ kind: 'focus', ...values, id: newId(), startedAt: this.now(), pausedAt: null, pausedFor: 0 });
  pause = async () => {
    const { timer } = this.view;
    if (timer && !timer.pausedAt) await this.keep({ ...timer, pausedAt: this.now() });
  };
  resume = async () => {
    const { timer } = this.view;
    if (timer?.pausedAt) await this.keep({ ...timer, pausedFor: timer.pausedFor + Math.max(0, this.now() - timer.pausedAt), pausedAt: null });
  };
  /** Stops early and keeps the whole minutes done so far. Returns how many. */
  stop = async (): Promise<number> => {
    const { timer } = this.view;
    if (!timer) return 0;
    const minutes = Math.floor(elapsed(timer, this.now()) / MINUTE);
    if (timer.kind === 'focus' && minutes >= 1) await this.end(timer, minutes, this.now());
    else await this.keep(null);
    return minutes;
  };
  /** Puts away "session done". */
  clear = () => this.set({ finished: null });
}

let current: { db: Database; service: FocusService } | undefined;
export function focusService(db: Database): FocusService {
  if (current?.db !== db) current = { db, service: new FocusService(db) };
  return current.service;
}
