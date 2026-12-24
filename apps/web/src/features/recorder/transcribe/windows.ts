import type { TranscriptSegment } from '@uninote/core';
import { RATE } from '../media';

/** Speech models read a short stretch at a time. These decide where to cut, and turn what comes back into lines. */

/** How quiet a tenth of a second is judged by. */
const FRAME = RATE / 10;
/** Quieter than this is silence. Models make up words when they are given none. */
const SILENCE = 0.0025;

const loudness = (samples: Float32Array, from: number, to: number) => {
  let sum = 0;
  for (let i = from; i < to; i++) sum += samples[i]! * samples[i]!;
  return Math.sqrt(sum / Math.max(1, to - from));
};

/** The best place to stop, as a sample number: the quietest moment in the last part, so that no word is cut in half. */
export function cutPoint(samples: Float32Array): number {
  let best = samples.length;
  let quietest = Infinity;
  for (let at = Math.floor(samples.length * 0.55); at + 2 * FRAME <= samples.length; at += FRAME / 2) {
    const level = loudness(samples, at, at + 2 * FRAME);
    // A later pause wins when they are about as quiet.
    if (level <= quietest * 1.05) {
      quietest = Math.min(level, quietest);
      best = at + FRAME;
    }
  }
  return best;
}

/** Whether nothing is said: not even the loudest half second stands out. */
export function isSilent(samples: Float32Array): boolean {
  for (let at = 0; at < samples.length; at += 5 * FRAME) if (loudness(samples, at, Math.min(samples.length, at + 5 * FRAME)) > SILENCE) return false;
  return true;
}

/** Quiet lecture halls are brought up to an ordinary level, which models read better. Never made louder than eight times. */
export function level(samples: Float32Array<ArrayBuffer>): Float32Array<ArrayBuffer> {
  let peak = 0;
  for (const s of samples) peak = Math.max(peak, Math.abs(s));
  const gain = Math.min(8, 0.6 / Math.max(peak, 1e-6));
  return gain <= 1 ? samples : samples.map((s) => s * gain);
}

/** Takes out what models write when they lose the thread: the same words over and over, and notes such as [Music]. */
export function tidy(text: string): string {
  const words = text.replace(/\[[^\]]{0,40}\]|\([^)]{0,20}(?:music|applause|laughter|silence|noise)[^)]{0,20}\)|[♪♫]/gi, ' ').split(/\s+/).filter(Boolean);
  const plain = (w: string | undefined) => w?.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const out: string[] = [];
  for (let i = 0; i < words.length; ) {
    let skipped = false;
    // Up to twelve words, repeated four times or more. People do say a word two or three times.
    for (let size = 1; size <= 12 && !skipped; size++) {
      let times = 1;
      while (i + (times + 1) * size <= words.length && words.slice(i, i + size).every((w, n) => plain(w) === plain(words[i + times * size + n]))) times++;
      if (times < 4) continue;
      out.push(...words.slice(i, i + size));
      i += times * size;
      skipped = true;
    }
    if (!skipped) out.push(words[i++]!);
  }
  return out.join(' ');
}

const LONG = 220;
const SHORT = 25;

/**
 * Lines of about a sentence each. The models used here do not say when each word was said, so times inside a
 * stretch are worked out from how much text comes before. That is right to a second or two.
 */
export function linesOf(text: string, from: number, to: number): TranscriptSegment[] {
  const clean = tidy(text);
  if (!clean) return [];
  const parts: string[] = [];
  for (const sentence of clean.match(/.+?(?:[.!?。！？…]+["'”’)]*(?=\s|$)|[。！？]|$)/gsu) ?? [clean]) {
    let rest = sentence.trim();
    while (rest.length > LONG) {
      const cut = Math.max(rest.lastIndexOf(', ', LONG) + 1, 0) || rest.lastIndexOf(' ', LONG) || LONG;
      parts.push(rest.slice(0, cut > 0 ? cut : LONG).trim());
      rest = rest.slice(cut > 0 ? cut : LONG).trim();
    }
    const last = parts.at(-1);
    if (last && (rest.length < SHORT || last.length < SHORT) && last.length + rest.length < LONG) parts[parts.length - 1] = `${last} ${rest}`.trim();
    else if (rest) parts.push(rest);
  }
  const total = parts.reduce((n, p) => n + p.length, 0);
  const tenth = (n: number) => Math.round(n * 10) / 10;
  let before = 0;
  return parts.map((part) => {
    const start = from + ((to - from) * before) / total;
    before += part.length;
    return { start: tenth(start), end: tenth(from + ((to - from) * before) / total), text: part };
  });
}
