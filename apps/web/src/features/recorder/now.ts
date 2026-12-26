/**
 * Which recording is being made, and how far in it is. For anything that wants to tie itself to a moment of the
 * lecture, such as handwriting. Tiny on purpose, so asking does not load the recorder.
 */
export interface Now {
  recordingId: string;
  /** Seconds of sound so far. It stands still while paused. */
  seconds: number;
  paused: boolean;
  /** Which piece of the recording this is, and how far into that: only this stays right after it was cut short. See `moments.ts`. */
  segment: number;
  into: number;
}

let ask: (() => Now | null) | undefined;
/** Null when nothing is being recorded in this window. */
export const recordingNow = (): Now | null => ask?.() ?? null;
/** For the recorder only. */
export const answerNow = (answer: () => Now | null) => void (ask = answer);
