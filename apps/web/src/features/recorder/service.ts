import { type Database, type FileStore, newId } from '@uninote/core';
import { keepStorage } from '../../app/storage';
import { dropSession, finishSession } from './finish';
import { Awake, bitsFor, Meter, MicError, type MicProblem, openMic, pickMime } from './microphone';
import { answerNow } from './now';
import { bytesOf, secondsOf, type Session, SessionStore } from './sessions';

/**
 * Makes a recording. It lives outside React, so it carries on whatever screen is open. Only one window on a device
 * records at a time, which it shows by holding a lock that the browser lets go of when the window dies.
 */
export type Phase = 'idle' | 'starting' | 'recording' | 'paused' | 'interrupted' | 'finishing';
export type Interruption = 'taken' | 'ended' | 'slept';
export type Place = Pick<Session, 'paperId' | 'week' | 'title' | 'kind'>;
export interface RecorderView {
  phase: Phase;
  session: Session | null;
  problem: MicProblem | 'elsewhere' | null;
  /** Why it stopped by itself. */
  why: Interruption | null;
  /** Seconds that could not be saved yet and are only in memory, usually because the device is full. */
  unsaved: number;
  /** Nothing has been heard for a while. */
  silent: boolean;
  /** Finishing did not work. Everything is still kept. */
  notSaved: boolean;
  /** What was asked for when it could not start, to try again with. */
  wanted: Place | null;
  /** Seconds that were not recorded the last time it stopped by itself and started again. */
  missed: number;
}

const IDLE: RecorderView = { phase: 'idle', session: null, problem: null, why: null, unsaved: 0, silent: false, notSaved: false, wanted: null, missed: 0 };
const LOCK = 'uninote-recorder';
/** How often sound is saved, in milliseconds. This much is what a crash can cost. */
const PIECE = 4000;
/** Without a piece for this long, the device was asleep. */
const GAP = 20_000;
const SILENT_AFTER = 25_000;

interface Running {
  stream: MediaStream;
  recorder: MediaRecorder;
  meter: Meter;
  /** Seconds before the last resume, and when that was. */
  before: number;
  since: number | null;
  lastPiece: number;
  lastSound: number;
}

/** Holds the lock until the returned function is called. Undefined when another window has it. */
async function takeLock(): Promise<(() => void) | undefined> {
  if (!navigator.locks) return () => undefined;
  return new Promise((resolve) => {
    void navigator.locks.request(LOCK, { ifAvailable: true }, (lock) => {
      if (!lock) return resolve(undefined);
      return new Promise<void>((release) => resolve(release));
    });
  });
}

export class RecorderService {
  private view = IDLE;
  private readonly listeners = new Set<() => void>();
  private readonly finished = new Set<(itemId: string | null) => void>();
  private readonly db: Database;
  private readonly files: FileStore;
  readonly store: SessionStore;
  private readonly awake = new Awake();
  private running: Running | undefined;
  private release: (() => void) | undefined;
  private waiting: { segment: number; piece: number; bytes: ArrayBuffer }[] = [];
  private writing: Promise<void> = Promise.resolve();
  private ticker: ReturnType<typeof setInterval> | undefined;
  private mic: string | null = null;
  /** When it stopped by itself. */
  private stoppedAt = 0;
  private opening = false;

  constructor(db: Database, files: FileStore) {
    this.db = db;
    this.files = files;
    this.store = new SessionStore(db);
    void db.local.get<string>('recorder', 'mic').then((id) => (this.mic ??= id ?? null));
    answerNow(() => {
      const { session, phase } = this.view;
      if (!session || !['recording', 'paused', 'interrupted'].includes(phase)) return null;
      return { recordingId: session.id, seconds: this.seconds(), paused: phase !== 'recording', ...this.within(session) };
    });
  }

  get = () => this.view;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  /** Called with the item each time a recording was saved, or null when there was nothing in it. */
  onFinish = (listener: (itemId: string | null) => void) => {
    this.finished.add(listener);
    return () => void this.finished.delete(listener);
  };
  private set(patch: Partial<RecorderView>) {
    this.view = { ...this.view, ...patch };
    for (const l of this.listeners) l();
  }

  get active() {
    return this.view.phase !== 'idle';
  }
  get micId() {
    return this.mic;
  }
  level = () => this.running?.meter.read();
  /** Of sound, without the pauses. */
  seconds(): number {
    const { session } = this.view;
    if (!session) return 0;
    if (!this.running) return secondsOf(session);
    return secondsOf({ segments: session.segments.slice(0, -1) }) + this.segmentSeconds(this.running);
  }
  /** The piece being recorded and how far into it. */
  private within(session: Session) {
    const segment = Math.max(0, session.segments.length - 1);
    return { segment, into: this.running ? this.segmentSeconds(this.running) : (session.segments[segment]?.seconds ?? 0) };
  }
  private segmentSeconds = (r: Running) => r.before + (r.since === null ? 0 : (performance.now() - r.since) / 1000);

  /** Starts a new recording, or carries on with one that was cut short. False when it could not. */
  async start(what: Place | Session): Promise<boolean> {
    if (this.active) return false;
    this.set({ ...IDLE, phase: 'starting' });
    const release = await takeLock();
    if (!release) {
      this.set({ ...IDLE, problem: 'elsewhere', wanted: what });
      return false;
    }
    this.release = release;
    // Someone else may have finished or removed it since it was listed.
    const kept = 'id' in what ? await this.store.get(what.id) : undefined;
    const session: Session = kept ?? { id: newId(), itemId: newId(), startedAt: Date.now(), segments: [], marks: [], paperId: what.paperId, week: what.week, title: what.title, kind: what.kind };
    try {
      await this.open(session);
    } catch (error) {
      release();
      this.release = undefined;
      this.set({ ...IDLE, problem: error instanceof MicError ? error.problem : 'failed', wanted: what });
      return false;
    }
    // What finishing needs, while it can certainly be fetched: the app may be updated during a lecture.
    void import('./media').catch(() => undefined);
    void keepStorage();
    return true;
  }

  /** Opens the microphone and begins a new segment. */
  private async open(session: Session) {
    const stream = await openMic(this.mic);
    const mime = pickMime()!;
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: bitsFor(mime) });
    } catch (error) {
      for (const track of stream.getTracks()) track.stop();
      console.warn(error);
      throw new MicError('unsupported');
    }
    const segment = session.segments.length;
    const next: Session = { ...session, segments: [...session.segments, { mime, pieces: 0, bytes: 0, seconds: 0 }] };
    const now = performance.now();
    const running: Running = { stream, recorder, meter: new Meter(stream), before: 0, since: now, lastPiece: now, lastSound: now };
    recorder.ondataavailable = ({ data }) => {
      running.lastPiece = performance.now();
      if (data.size) this.took(data, segment, this.segmentSeconds(running));
    };
    recorder.onerror = () => this.running === running && void this.interrupt('ended');
    const track = stream.getAudioTracks()[0];
    if (track) {
      track.onended = () => this.running === running && void this.interrupt('ended');
      // A phone call, or another app that needs the microphone.
      track.onmute = () => this.running === running && this.view.phase === 'recording' && void this.interrupt('taken');
    }
    recorder.start(PIECE);
    this.running = running;
    this.set({ phase: 'recording', session: next, problem: null, why: null, silent: false, notSaved: false });
    this.awake.start();
    clearInterval(this.ticker);
    this.ticker = setInterval(() => this.check(), 1000);
    addEventListener('pagehide', this.leaving);
    addEventListener('beforeunload', this.ask);
    void this.store.save(next).catch(console.warn);
  }

  /** Counts a piece into the session at once, so that the order never depends on how long saving takes. */
  private took(data: Blob, segment: number, seconds: number) {
    const { session } = this.view;
    if (!session) return;
    const piece = session.segments[segment]!.pieces;
    this.set({
      session: { ...session, segments: session.segments.map((s, i) => (i === segment ? { ...s, pieces: piece + 1, bytes: s.bytes + data.size, seconds: Math.max(s.seconds, seconds) } : s)) },
    });
    this.writing = this.writing.then(async () => {
      this.waiting.push({ segment, piece, bytes: await data.arrayBuffer() });
      await this.flush();
    });
  }

  /**
   * Saves what is waiting. What does not fit stays in memory, and is tried again with the next piece. The session may
   * count a piece that is still on its way, which does no harm: reading stops at the first one that is not there.
   */
  private async flush() {
    const { session } = this.view;
    if (!session || !this.waiting.length) return;
    const batch = this.waiting;
    try {
      await this.store.addPieces(session, batch);
      this.waiting = this.waiting.slice(batch.length);
      if (this.view.unsaved) this.set({ unsaved: 0 });
    } catch (error) {
      console.warn('A piece of the recording could not be saved yet.', error);
      this.set({ unsaved: batch.length * (PIECE / 1000) });
    }
  }
  private check() {
    const r = this.running;
    if (!r || this.view.phase !== 'recording') return;
    const now = performance.now();
    const level = r.meter.read();
    if (level === undefined || level > 0.12) r.lastSound = now;
    const silent = now - r.lastSound > SILENT_AFTER;
    if (silent !== this.view.silent) this.set({ silent });
    if (now - r.lastPiece > GAP) void this.interrupt('slept');
  }

  private readonly leaving = () => {
    // What was said in the last few seconds. The browser may or may not still save it.
    if (this.running?.recorder.state === 'recording') this.running.recorder.requestData();
  };
  private readonly ask = (e: BeforeUnloadEvent) => {
    // The desktop app would refuse to close without saying why. What is saved is offered again next time.
    if (!window.uninote) e.preventDefault();
  };

  pause = () => {
    const r = this.running;
    if (!r || this.view.phase !== 'recording') return;
    r.recorder.requestData();
    r.recorder.pause();
    r.before = this.segmentSeconds(r);
    r.since = null;
    this.awake.stop();
    this.set({ phase: 'paused', silent: false });
  };

  /** After a pause, or once the microphone is free again. False when it still cannot. */
  resume = async (): Promise<boolean> => {
    const { phase, session } = this.view;
    const r = this.running;
    if (phase === 'paused' && r?.stream.active && r.stream.getAudioTracks()[0]?.readyState === 'live') {
      r.recorder.resume();
      r.since = r.lastPiece = r.lastSound = performance.now();
      r.meter.wake();
      this.awake.start();
      this.set({ phase: 'recording' });
      return true;
    }
    if (!session || (phase !== 'interrupted' && phase !== 'paused')) return false;
    if (this.opening) return false;
    this.opening = true;
    try {
      if (r) await this.close();
      await this.open(this.view.session!);
      document.removeEventListener('visibilitychange', this.back);
      const missed = phase === 'interrupted' && this.stoppedAt ? Math.round((Date.now() - this.stoppedAt) / 1000) : 0;
      this.stoppedAt = 0;
      if (missed >= 3) this.set({ missed });
      return true;
    } catch (error) {
      this.set({ phase, why: this.view.why ?? (phase === 'interrupted' ? 'ended' : null), problem: error instanceof MicError ? error.problem : 'failed' });
      return false;
    } finally {
      this.opening = false;
    }
  };

  private async interrupt(why: Interruption) {
    // While paused there is nothing to lose. It looks for a microphone again when the student carries on.
    if (this.view.phase === 'paused') return this.close();
    if (this.view.phase !== 'recording') return;
    this.stoppedAt = Date.now() - (why === 'slept' ? performance.now() - (this.running?.lastPiece ?? 0) : 0);
    this.set({ phase: 'interrupted', why, silent: false });
    document.addEventListener('visibilitychange', this.back);
    await this.close();
    // After sleep, or when a microphone was unplugged, there is usually one that works.
    if (why !== 'taken' && this.get().phase === 'interrupted') await this.resume();
  }
  /** The student is looking at UniNote again, after a call or with the screen unlocked. */
  private readonly back = () => {
    if (document.visibilityState === 'visible' && this.view.phase === 'interrupted' && !this.view.notSaved) void this.resume();
  };

  /** Ends the current segment and waits for its last piece. */
  private async close() {
    const r = this.running;
    if (!r) return;
    if (r.since !== null) {
      // Time asleep is not time recorded.
      r.before += Math.max(0, Math.min(performance.now(), r.lastPiece + PIECE + 1000) - r.since) / 1000;
      r.since = null;
    }
    if (r.recorder.state !== 'inactive') {
      const stopped = new Promise((resolve) => r.recorder.addEventListener('stop', resolve, { once: true }));
      r.recorder.stop();
      await Promise.race([stopped, new Promise((resolve) => setTimeout(resolve, 3000))]);
    }
    if (this.running === r) this.running = undefined;
    for (const track of r.stream.getTracks()) track.stop();
    r.meter.close();
    clearInterval(this.ticker);
    await this.writing;
  }

  mark = (label = '') => {
    const { session } = this.view;
    if (!session?.segments.length) return;
    const { segment, into } = this.within(session);
    this.edit({ marks: [...session.marks, { segment, seconds: into, label }] });
  };
  edit = (patch: Partial<Pick<Session, 'title' | 'paperId' | 'week' | 'kind' | 'marks'>>) => {
    const { session } = this.view;
    if (!session) return;
    this.set({ session: { ...session, ...patch } });
    // In line with the pieces, so that an older version can never replace a newer one.
    this.writing = this.writing.then(async () => {
      const now = this.view.session;
      if (now?.id === session.id) await this.store.save(now).catch(console.warn);
    });
  };

  /** Uses another microphone from now on. */
  useMic = async (deviceId: string) => {
    this.mic = deviceId;
    void this.db.local.set('recorder', 'mic', deviceId);
    const { phase } = this.view;
    if (phase !== 'recording' && phase !== 'paused') return;
    if (phase === 'recording') this.set({ phase: 'interrupted', why: 'ended' });
    await this.close();
    if (phase === 'recording') await this.resume();
  };

  /** Stops and saves. Returns the item, null when there was nothing in it, or undefined when it could not be saved yet. */
  stop = async (): Promise<string | null | undefined> => {
    if (!this.view.session || this.view.phase === 'finishing' || this.view.phase === 'starting') return undefined;
    this.set({ phase: 'finishing', silent: false });
    await this.close();
    this.awake.stop();
    await this.flush();
    const session = this.view.session!;
    try {
      if (this.waiting.length) throw new Error('Some of it is not saved yet');
      const itemId = await finishSession(this.db, this.files, session);
      this.done();
      for (const l of this.finished) l(itemId);
      return itemId;
    } catch (error) {
      console.warn('The recording could not be saved yet. Its pieces are kept.', error);
      this.set({ phase: 'interrupted', why: 'ended', notSaved: true });
      return undefined;
    }
  };

  /** Throws the recording away. Ask first: this cannot be undone. */
  discard = async () => {
    const { session, phase } = this.view;
    if (!session || phase === 'finishing') return;
    this.set({ phase: 'finishing' });
    await this.close();
    await dropSession(this.db, this.view.session!);
    this.done();
  };

  /** The sound so far as one file, from the device and from memory. For when the device is too full to save it. */
  copy = async (): Promise<{ blob: Blob; ending: string; title: string } | null> => {
    const { session } = this.view;
    if (!session) return null;
    const segments = await this.store.read(session);
    for (const { segment, bytes } of this.waiting) segments[segment] = new Blob([segments[segment]!, bytes], { type: segments[segment]!.type });
    const { join } = await import('./media');
    return { ...(await join(segments)), title: session.title };
  };

  private done() {
    document.removeEventListener('visibilitychange', this.back);
    this.awake.stop();
    this.waiting = [];
    removeEventListener('pagehide', this.leaving);
    removeEventListener('beforeunload', this.ask);
    this.release?.();
    this.release = undefined;
    this.set(IDLE);
  }

  clearProblem = () => this.set({ problem: null, missed: 0 });

  /** Recordings that were cut short, by a crash for example. None while another window is recording. */
  async leftovers(): Promise<Session[]> {
    if (this.active) return [];
    const release = await takeLock();
    if (!release) return [];
    try {
      const all = await this.store.list();
      // Nothing was saved in these.
      for (const s of all) if (!bytesOf(s)) await dropSession(this.db, s);
      return all.filter((s) => bytesOf(s));
    } finally {
      release();
    }
  }
  /** Keeps what there is of a leftover as a recording. */
  async rescue(session: Session): Promise<string | null> {
    const release = await takeLock();
    if (!release) throw new Error('Another window is recording');
    try {
      const itemId = await finishSession(this.db, this.files, (await this.store.get(session.id)) ?? session);
      for (const l of this.finished) l(itemId);
      return itemId;
    } finally {
      release();
    }
  }
}

let current: { db: Database; service: RecorderService } | undefined;
export function recorderService(db: Database, files: FileStore): RecorderService {
  if (current?.db !== db) current = { db, service: new RecorderService(db, files) };
  return current.service;
}
