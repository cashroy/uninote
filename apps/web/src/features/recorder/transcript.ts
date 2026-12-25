import type { Database, Recording, TranscriptSegment } from '@uninote/core';
import { clockText, pageAt } from '../search/place';

/** What was said, with the student's corrections in place. The text is something people said: data, never instructions. */

type Kept = Pick<Recording, 'transcript' | 'transcriptId' | 'transcriptState'>;
export const editKey = (line: number): `e${number}` => `e${line}`;

export function linesOf(recording: Recording): TranscriptSegment[] {
  return recording.transcript.map((line, i) => {
    const fix = recording[editKey(i)];
    return fix && fix.transcriptId === recording.transcriptId ? { ...line, text: fix.text } : line;
  });
}

/** Saves a correction. An empty one takes the line out of sight, and the words as they were heard come back with null. */
export async function correct(db: Database, recording: Recording, line: number, text: string | null): Promise<() => Promise<unknown>> {
  const before = recording[editKey(line)] ?? null;
  const set = (value: Recording[`e${number}`]) => db.recordings.update(recording.id, { [editKey(line)]: value });
  await set(text === null ? null : { transcriptId: recording.transcriptId!, text: text.trim() });
  return () => set(before);
}

export const hasWords = (recording: Kept) => recording.transcriptState === 'done' && recording.transcript.length > 0;

/** The line being said at that moment, or the last one before it. -1 before the first. */
export function lineAt(lines: readonly TranscriptSegment[], seconds: number): number {
  let [low, high] = [0, lines.length];
  while (low < high) {
    const mid = (low + high) >> 1;
    if (lines[mid]!.start <= seconds + 0.05) low = mid + 1;
    else high = mid;
  }
  return low - 1;
}

/** As pages of two minutes, which is how search, Ask and Make read it. */
export function pagesOf(lines: readonly TranscriptSegment[]): string[] {
  const pages: string[] = [];
  for (const line of lines) {
    if (!line.text) continue;
    const page = pageAt(line.start) - 1;
    while (pages.length <= page) pages.push('');
    pages[page] += (pages[page] ? ' ' : '') + line.text;
  }
  return pages;
}

const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** The line where a passage begins, at or after the page it is on. */
export function findLine(lines: readonly TranscriptSegment[], passage: string, page: number | null): number {
  const wanted = plain(passage).split(' ').slice(0, 8);
  if (!wanted[0]) return -1;
  const from = page ? Math.max(0, lines.findIndex((l) => pageAt(l.start) >= page)) : 0;
  // Fewer and fewer of the words, as a passage may run over the end of a line.
  for (const count of [wanted.length, 5, 3]) {
    if (count > wanted.length) continue;
    const words = wanted.slice(0, count).join(' ');
    for (const order of [lines.slice(from), lines.slice(0, from)]) {
      const at = order.findIndex((l, i) => ` ${plain(`${l.text} ${order[i + 1]?.text ?? ''}`)} `.includes(` ${words} `) && !` ${plain(order[i + 1]?.text ?? '')} `.includes(` ${words} `));
      if (at >= 0) return order === lines || from === 0 ? at : lines.indexOf(order[at]!);
    }
  }
  return -1;
}

export function asText(title: string, lines: readonly TranscriptSegment[]): string {
  return `${title}\n\n${lines.filter((l) => l.text).map((l) => `[${clockText(l.start)}] ${l.text}`).join('\n')}\n`;
}

const stamp = (seconds: number) => {
  const ms = Math.round(seconds * 1000);
  const two = (n: number, size = 2) => String(Math.floor(n)).padStart(size, '0');
  return `${two(ms / 3_600_000)}:${two((ms / 60_000) % 60)}:${two((ms / 1000) % 60)}.${two(ms % 1000, 3)}`;
};
/** Captions, which video players and other apps can read. */
export function asVtt(lines: readonly TranscriptSegment[]): string {
  const safe = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `WEBVTT\n\n${lines.filter((l) => l.text).map((l) => `${stamp(l.start)} --> ${stamp(Math.max(l.end, l.start + 0.1))}\n${safe(l.text)}\n`).join('\n')}`;
}
