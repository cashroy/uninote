/** Everything that differs between browsers when recording. */

export type MicProblem = 'refused' | 'none' | 'busy' | 'unsupported' | 'failed';
export class MicError extends Error {
  readonly problem: MicProblem;
  constructor(problem: MicProblem) {
    super(problem);
    this.name = 'MicError';
    this.problem = problem;
  }
}

/** All browsers on an iPhone or iPad, and Safari on a Mac. */
export const isApple = () => /AppleWebKit/.test(navigator.userAgent) && !/Chrom(e|ium)\//.test(navigator.userAgent);
export const isPhoneOrTablet = () => /iPhone|iPad|iPod|Android/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** Opus sounds better for its size. Safari says it can write WebM too, but only plays its own MP4 everywhere. */
const OPUS = ['audio/webm;codecs=opus', 'audio/webm'];
const AAC = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4'];
export function pickMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  return (isApple() ? [...AAC, ...OPUS] : [...OPUS, ...AAC]).find((m) => MediaRecorder.isTypeSupported(m));
}
/** Plenty for speech, and small enough that a three hour lecture is under 100 MB. */
export const bitsFor = (mime: string) => (mime.includes('mp4') ? 64_000 : 48_000);
export const MB_AN_HOUR = 25;

export const canRecord = () => !!navigator.mediaDevices?.getUserMedia && !!pickMime();

export async function openMic(deviceId?: string | null): Promise<MediaStream> {
  if (!canRecord()) throw new MicError('unsupported');
  // The filters made for calls remove anyone who is not close to the microphone, such as a lecturer.
  const audio: MediaTrackConstraints = { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true };
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: { ...audio, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) } });
  } catch (error) {
    const { name } = error as Error;
    // The microphone picked last time is not plugged in.
    if (deviceId && (name === 'OverconstrainedError' || name === 'NotFoundError')) return openMic();
    if (name === 'NotAllowedError' || name === 'SecurityError') throw new MicError('refused');
    if (name === 'NotFoundError' || name === 'OverconstrainedError') throw new MicError('none');
    if (name === 'NotReadableError' || name === 'AbortError') throw new MicError('busy');
    console.warn(error);
    throw new MicError('failed');
  }
}

/** The microphones to choose from. Their names are only known once one was allowed. */
export async function listMics(): Promise<{ id: string; label: string }[]> {
  const all = (await navigator.mediaDevices?.enumerateDevices?.().catch(() => [])) ?? [];
  return all.filter((d) => d.kind === 'audioinput' && d.deviceId && d.label).map((d) => ({ id: d.deviceId, label: d.label }));
}

/** How loud it is right now, from 0 to 1. Undefined while the browser does not let us listen in. */
export class Meter {
  private readonly context: AudioContext | undefined;
  private readonly analyser: AnalyserNode | undefined;
  private readonly data = new Float32Array(1024);

  constructor(stream: MediaStream) {
    try {
      this.context = new AudioContext();
      this.analyser = this.context.createAnalyser();
      this.analyser.fftSize = this.data.length;
      this.context.createMediaStreamSource(stream).connect(this.analyser);
      this.wake();
    } catch (error) {
      console.warn('The level cannot be shown.', error);
    }
  }
  /** Some browsers only allow this after a press. */
  wake() {
    if (this.context?.state !== 'running') void this.context?.resume().catch(() => undefined);
  }
  read(): number | undefined {
    if (!this.analyser || this.context?.state !== 'running') return undefined;
    this.analyser.getFloatTimeDomainData(this.data);
    let sum = 0;
    for (const s of this.data) sum += s * s;
    const db = 20 * Math.log10(Math.sqrt(sum / this.data.length) + 1e-7);
    // From about -65 dB, a quiet room, to -10 dB, someone speaking close by.
    return Math.min(1, Math.max(0, (db + 65) / 55));
  }
  close() {
    void this.context?.close().catch(() => undefined);
  }
}

/** Asks the screen to stay on while it is shown. Not every browser can. */
export class Awake {
  private lock: WakeLockSentinel | undefined;
  private wanted = false;
  private readonly again = () => void (this.wanted && document.visibilityState === 'visible' && this.take());

  static get possible() {
    return typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  }
  start() {
    if (this.wanted) return;
    this.wanted = true;
    document.addEventListener('visibilitychange', this.again);
    this.again();
  }
  stop() {
    this.wanted = false;
    document.removeEventListener('visibilitychange', this.again);
    void this.lock?.release().catch(() => undefined);
    this.lock = undefined;
  }
  private async take() {
    if (!Awake.possible) return;
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (this.wanted) this.lock = lock;
      else await lock.release();
    } catch {
      // Low battery, for example.
    }
  }
}
