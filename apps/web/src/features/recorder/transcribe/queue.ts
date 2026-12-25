import { type Database, type FileStore, newId, type Recording, type TranscriptSegment } from '@uninote/core';
import type { AudioReader } from '../media';
import { isPhoneOrTablet } from '../microphone';
import { RATE } from '../rate';
import { type Problem, SpeechError, SpeechWorker } from './client';
import { modelFor } from './languages';
import { MODELS, type ModelId } from './store';
import { cutPoint, isSilent, linesOf } from './windows';

/**
 * Makes transcripts on this device, one recording at a time and in one window only. It says which recording it took,
 * in the record itself, so that another device leaves that one alone. What was written so far is kept here, so
 * closing the app costs a few seconds of work.
 */
export type SpeechWorkerLike = Pick<SpeechWorker, 'has' | 'download' | 'remove' | 'load' | 'hear' | 'close'>;
export interface Job {
  recordingId: string;
  state: 'opening' | 'hearing' | 'held';
  seconds: number;
  total: number;
  lines: TranscriptSegment[];
  /** Seconds of sound heard for each second of work, once that is known. */
  speed: number | null;
}
export interface QueueView {
  /** Which models are on this device. Null while finding out. */
  models: Record<ModelId, boolean> | null;
  download: { model: ModelId; done: number; total: number } | null;
  downloadProblem: { model: ModelId; problem: Problem } | null;
  job: Job | null;
  /** Recordings that this device could not do, and why. */
  problems: Record<string, Problem | 'no-audio' | 'not-here'>;
  /** Makes transcripts of new recordings by itself. */
  auto: boolean;
}

interface Partial {
  transcriptFor: string;
  at: number;
  lines: TranscriptSegment[];
  /** Times it was opened without getting anywhere. A device that runs out of memory would otherwise try for ever. */
  tries: number;
}

const AREA = 'transcribe';
/** Seconds of sound the model gets at a time. Moonshine reads what it gets. Whisper always reads 30, so that is filled. */
const STRETCH: Record<ModelId, number> = { english: 14, many: 28 };
const CLAIM_MS = 60 * 60_000;
const GIVE_UP = 3;
const SAVE_EVERY = 4;

export interface QueueOptions {
  worker?: () => SpeechWorkerLike;
  open?: (blob: Blob) => Promise<Pick<AudioReader, 'seconds' | 'samples' | 'close'>>;
  /** True while this device is recording, which comes first. */
  busy?: () => boolean;
  phone?: boolean;
  now?: () => number;
}

export class TranscribeQueue {
  private view: QueueView = { models: null, download: null, downloadProblem: null, job: null, problems: {}, auto: true };
  private readonly listeners = new Set<() => void>();
  private readonly db: Database;
  private readonly files: FileStore;
  private readonly o: Required<QueueOptions>;
  private readonly phone: boolean;
  private started = false;
  private wake: (() => void) | undefined;
  /** Asked for on this device, first come first served. These are done even on a phone. */
  private wanted: string[] = [];
  private stop: { id: string } | undefined;
  private current: SpeechWorkerLike | undefined;
  private downloading: SpeechWorkerLike | undefined;
  readonly ready: Promise<void>;

  constructor(db: Database, files: FileStore, options: QueueOptions = {}) {
    this.db = db;
    this.files = files;
    this.o = { worker: () => new SpeechWorker(), open: async (blob) => (await import('../media')).AudioReader.open(blob), busy: () => false, phone: isPhoneOrTablet(), now: Date.now, ...options };
    this.phone = this.o.phone;
    this.ready = this.look();
  }

  get = () => this.view;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  private set(patch: globalThis.Partial<QueueView>) {
    this.view = { ...this.view, ...patch };
    for (const l of this.listeners) l();
  }

  /** Finds out which models are here. Asks the browser only when one was ever downloaded, as it may have cleared it. */
  private async look() {
    const [had, wanted, auto] = await Promise.all([
      this.db.local.get<ModelId[]>(AREA, 'models'), this.db.local.get<string[]>(AREA, 'wanted'), this.db.local.get<boolean>(AREA, 'auto'),
    ]);
    this.wanted = wanted ?? [];
    const models = { english: false, many: false };
    if (had?.length) {
      const worker = this.o.worker();
      for (const id of had) models[id] = await worker.has(id).catch(() => false);
      worker.close();
    }
    this.set({ models, auto: auto ?? true });
    this.wake?.();
  }

  private async keepModels() {
    const models = this.view.models!;
    await this.db.local.set(AREA, 'models', (Object.keys(models) as ModelId[]).filter((m) => models[m]));
  }

  async downloadModel(model: ModelId): Promise<boolean> {
    if (this.downloading) return false;
    await this.ready;
    const worker = this.o.worker();
    this.downloading = worker;
    this.set({ download: { model, done: 0, total: 0 }, downloadProblem: null });
    try {
      await worker.download(model, (done, total) => this.downloading === worker && this.set({ download: { model, done, total } }));
      this.set({ models: { ...this.view.models!, [model]: true } });
      await this.keepModels();
      return true;
    } catch (error) {
      if (this.downloading === worker) this.set({ downloadProblem: { model, problem: error instanceof SpeechError ? error.problem : 'failed' } });
      return false;
    } finally {
      worker.close();
      if (this.downloading === worker) {
        this.downloading = undefined;
        this.set({ download: null });
      }
      this.wake?.();
    }
  }
  /** What has arrived stays, and the next try carries on from it. */
  cancelDownload = () => {
    const worker = this.downloading;
    this.downloading = undefined;
    this.set({ download: null });
    worker?.close();
  };
  async removeModel(model: ModelId) {
    const worker = this.o.worker();
    await worker.remove(model).finally(() => worker.close());
    this.set({ models: { ...this.view.models!, [model]: false } });
    await this.keepModels();
  }
  setAuto = async (auto: boolean) => {
    this.set({ auto });
    await this.db.local.set(AREA, 'auto', auto);
    this.wake?.();
  };

  /** Makes this one next, on this device, whoever else had it. Replaces a transcript that is there. */
  async want(recordingId: string, language: string) {
    await this.ready;
    const { [recordingId]: _, ...problems } = this.view.problems;
    this.set({ problems });
    this.wanted = [...this.wanted.filter((w) => w !== recordingId), recordingId];
    await this.db.local.setMany([[AREA, 'wanted', this.wanted], [AREA, `part/${recordingId}`, undefined], [AREA, 'language', language]]);
    await this.db.recordings.update(recordingId, { language, transcriptState: 'waiting', transcriptBy: this.claim() });
    this.wake?.();
  }
  /** Stops, and leaves the recording without a transcript until someone asks again. */
  async cancel(recordingId: string) {
    this.wanted = this.wanted.filter((w) => w !== recordingId);
    await this.db.local.setMany([[AREA, 'wanted', this.wanted], [AREA, `part/${recordingId}`, undefined]]);
    const recording = await this.db.recordings.get(recordingId);
    if (recording) await this.db.recordings.update(recordingId, { transcriptState: recording.transcript.length ? 'done' : 'none', transcriptBy: null });
    if (this.view.job?.recordingId === recordingId) {
      this.stop = { id: recordingId };
      this.current?.close();
    }
  }
  /** Lets go of what was in the way, such as recording. */
  poke = () => this.wake?.();

  private claim = () => ({ deviceId: this.db.deviceId, until: this.o.now() + CLAIM_MS });
  private taken = (r: Recording) => !!r.transcriptBy && r.transcriptBy.deviceId !== this.db.deviceId && r.transcriptBy.until > this.o.now();

  /** Works through what is waiting until the page closes. */
  start() {
    if (this.started) return;
    this.started = true;
    let woken = false;
    let rouse: (() => void) | undefined;
    this.wake = () => {
      woken = true;
      rouse?.();
    };
    this.db.onChange((tables) => tables.has('recordings') && this.wake?.());
    if (typeof addEventListener !== 'undefined') addEventListener('online', () => {
      this.set({ problems: Object.fromEntries(Object.entries(this.view.problems).filter(([, p]) => p !== 'not-here')) });
      this.wake?.();
    });
    const run = async () => {
      for (;;) {
        woken = false;
        const next = await this.next().catch(() => undefined);
        if (next) await alone(() => this.make(next)).catch(console.warn);
        else if (!woken) {
          await new Promise<void>((resolve) => {
            rouse = resolve;
            const timer = setTimeout(resolve, 60_000);
            (timer as { unref?: () => void }).unref?.();
          });
        }
      }
    };
    // One window for each library, for as long as it is open.
    if (typeof navigator !== 'undefined' && navigator.locks) void navigator.locks.request(`uninote-transcribe:${this.db.idb.name}`, run);
    else void run();
  }

  /** What to do next, if anything. */
  async next(): Promise<Recording | undefined> {
    await this.ready;
    const { models, auto, problems } = this.view;
    if (!models || this.o.busy()) return undefined;
    // Another window may have been asked.
    this.wanted = (await this.db.local.get<string[]>(AREA, 'wanted')) ?? [];
    const waiting = (await this.db.recordings.list()).filter((r) => r.transcriptState === 'waiting' && r.fileId && models[modelFor(r.language)] && (!problems[r.id] || problems[r.id] === 'not-here'));
    // Sync may have brought the sound since.
    for (const r of waiting.filter((r) => problems[r.id])) if (!(await this.files.has(r.fileId!))) waiting.splice(waiting.indexOf(r), 1);
    const asked = this.wanted.flatMap((id) => waiting.find((r) => r.id === id) ?? []);
    // A phone gets hot and may stop halfway, so there it is only done when asked for.
    const others = auto && !this.phone ? waiting.filter((r) => !this.taken(r)).sort((a, b) => b.recordedAt - a.recordedAt) : [];
    return asked[0] ?? others[0];
  }

  /** Makes one transcript, carrying on from where it stopped before. */
  async make(recording: Recording): Promise<void> {
    const { id, language } = recording;
    const model = modelFor(language);
    const key = `part/${id}`;
    const step = STRETCH[model];
    this.stop = undefined;
    if (this.view.problems[id]) this.set({ problems: Object.fromEntries(Object.entries(this.view.problems).filter(([k]) => k !== id)) });
    const job: Job = { recordingId: id, state: 'opening', seconds: 0, total: recording.durationSeconds, lines: [], speed: null };
    const show = (patch: globalThis.Partial<Job>) => this.set({ job: Object.assign(job, patch) && { ...job } });
    show({});
    let reader: Awaited<ReturnType<Required<QueueOptions>['open']>> | undefined;
    let worker: SpeechWorkerLike | undefined;
    const give = async (problem: QueueView['problems'][string]) => {
      this.set({ problems: { ...this.view.problems, [id]: problem } });
      this.wanted = this.wanted.filter((w) => w !== id);
      await this.db.local.set(AREA, 'wanted', this.wanted);
      // Another device may still manage, unless the sound itself is the trouble.
      const hopeless = problem === 'no-audio' || (problem === 'failed' && !this.phone);
      const now = await this.db.recordings.get(id);
      if (now?.transcriptState === 'waiting' && this.mine(now)) await this.db.recordings.update(id, { transcriptBy: null, ...(hopeless ? { transcriptState: 'failed' as const } : {}) });
    };
    try {
      const saved = await this.db.local.get<Partial>(AREA, key);
      const part: Partial = saved?.transcriptFor === `${recording.fileId}/${language}` ? saved : { transcriptFor: `${recording.fileId}/${language}`, at: 0, lines: [], tries: 0 };
      if (part.tries >= GIVE_UP) {
        await this.db.local.remove(AREA, key);
        return await give('failed');
      }
      part.tries++;
      await this.db.local.set(AREA, key, part);
      if (!this.mine(recording)) await this.db.recordings.update(id, { transcriptBy: this.claim() });

      const file = await this.db.files.get(recording.fileId!);
      const blob = file && (await this.files.open(file).catch(() => undefined));
      if (!blob) return await give('not-here');
      reader = await this.o.open(blob).catch(() => undefined);
      if (!reader) return await give('no-audio');
      show({ total: reader.seconds, seconds: part.at, lines: part.lines });

      worker = this.current = this.o.worker();
      await worker.load(model);
      if (this.stop) return;
      let [heard, worked, unsaved] = [0, 0, 0];
      while (part.at < reader.seconds - 0.05) {
        while (this.o.busy() && !this.stop) {
          if (job.state !== 'held') show({ state: 'held' });
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
        const now = await this.db.recordings.get(id);
        // Deleted, cancelled, or another device took it while this one was away.
        if (this.stop || now?.transcriptState !== 'waiting' || !this.mine(now)) return;
        if (now.transcriptBy!.until - this.o.now() < CLAIM_MS / 2) await this.db.recordings.update(id, { transcriptBy: this.claim() });

        const began = performance.now();
        const to = Math.min(reader.seconds, part.at + step);
        const samples = await reader.samples(part.at, to);
        const cut = to >= reader.seconds ? samples.length : cutPoint(samples);
        const length = cut / RATE;
        const text = isSilent(samples.subarray(0, cut)) ? '' : await worker.hear(samples.slice(0, cut), language);
        part.lines = [...part.lines, ...linesOf(text, part.at, part.at + length)];
        part.at += length;
        part.tries = 0;
        heard += length;
        worked += (performance.now() - began) / 1000;
        show({ state: 'hearing', seconds: part.at, lines: part.lines, speed: heard > 30 ? heard / worked : null });
        if (++unsaved >= SAVE_EVERY) {
          unsaved = 0;
          await this.db.local.set(AREA, key, part);
        }
      }
      await this.db.write(async (tx) => {
        const now = await tx.recordings.get(id);
        if (now?.transcriptState !== 'waiting' || !this.mine(now)) return;
        await tx.recordings.update(id, { transcript: part.lines, transcriptState: 'done', transcriptId: newId(), transcriptBy: null });
      });
      this.wanted = this.wanted.filter((w) => w !== id);
      await this.db.local.setMany([[AREA, 'wanted', this.wanted], [AREA, key, undefined]]);
    } catch (error) {
      if (this.stop) return;
      console.warn('The transcript could not be made.', error);
      if (error instanceof SpeechError && error.problem === 'missing') {
        // The browser cleared the model. Ask for the download again.
        this.set({ models: { ...this.view.models!, [model]: false } });
        return await this.keepModels();
      }
      if ((error as Error)?.name === 'NoAudio') return await give('no-audio');
      const part = await this.db.local.get<Partial>(AREA, key);
      if (!part || part.tries >= GIVE_UP) await give('failed');
    } finally {
      reader?.close();
      worker?.close();
      this.current = undefined;
      this.stop = undefined;
      this.set({ job: null });
    }
  }
  private mine = (r: Recording) => r.transcriptBy?.deviceId === this.db.deviceId;
}

/** The models are large, so windows with different libraries take turns, one transcript at a time. */
const alone = (work: () => Promise<void>): Promise<void> =>
  typeof navigator !== 'undefined' && navigator.locks ? navigator.locks.request('uninote-transcribing', work) as Promise<void> : work();

/** Whether this copy of the app comes with the models. A development build may not. */
export async function modelsOffered(model: ModelId, base = import.meta.env.BASE_URL): Promise<boolean> {
  // Nobody can tell without a connection. Pressing the button says so.
  if (!navigator.onLine) return true;
  try {
    const answer = await fetch(`${base}models/${MODELS[model].folder}/tokenizer.0`, { method: 'HEAD' });
    return answer.ok && !answer.headers.get('Content-Type')?.startsWith('text/html');
  } catch {
    return true;
  }
}

let current: { db: Database; queue: TranscribeQueue } | undefined;
export function transcribeQueue(db: Database, files: FileStore, options?: QueueOptions): TranscribeQueue {
  if (current?.db !== db) current = { db, queue: new TranscribeQueue(db, files, options) };
  return current.queue;
}
