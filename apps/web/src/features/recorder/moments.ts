import type { InkHeard, Recording } from '@uninote/core';

type Moment = Pick<InkHeard, 'recordingId' | 'segment' | 'seconds'>;

/**
 * Finds a moment that was noted while a recording was being made. Where a piece lands in the finished file is only known
 * at the end: the last seconds before a crash are lost, and pieces that could not be joined are recordings of their own.
 */
export function locate(moment: Moment, get: (recordingId: string) => Recording | undefined): { recording: Recording; at: number } | null {
  const { recordingId, segment, seconds } = moment;
  const whole = get(recordingId);
  const part = whole?.parts.find((p) => p.segment === segment);
  if (whole && part) return { recording: whole, at: part.at + Math.min(seconds, part.seconds) };
  // One that an older copy of the app finished does not say. Its first piece starts at the beginning.
  if (whole && !whole.parts.length && segment === 0) return { recording: whole, at: Math.min(seconds, whole.durationSeconds) };
  const apart = get(`${recordingId}-${segment}`);
  return apart ? { recording: apart, at: Math.min(seconds, apart.durationSeconds) } : null;
}
