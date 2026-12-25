import type { PageDoc } from './doc';
import { bounds, union } from './geometry';
import { type Rect, STRIDE, type Stroke } from './types';

type Turned = { width: number; height: number; turned: 0 | 90 | 180 | 270 };

/** Strokes that can be writing. Highlighter never is. */
export const writing = (doc: Pick<PageDoc, 'all'>): Stroke[] => doc.all().filter((e): e is Stroke => e.kind === 'stroke' && e.style.tool !== 'highlighter');

/**
 * Stands for the writing on a page: the same on every device, and different once something is written or erased. Moving
 * or recolouring keeps the moment something was written, so neither makes the page look unread.
 */
export function inkStamp(doc: Pick<PageDoc, 'all'>): string {
  const all = writing(doc).map((e) => Math.round(e.at / 10)).sort((a, b) => a - b);
  let [a, b] = [0x811c9dc5, 5381];
  for (const at of all) {
    a = Math.imul(a ^ (at % 0x7fffffff), 0x01000193);
    b = (Math.imul(b, 33) + (at % 65521)) | 0;
  }
  return all.length ? `${all.length}.${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}` : '';
}

/** What was typed on a page: text boxes and the names of links, in reading order. */
export function typedText(doc: Pick<PageDoc, 'all'>): string {
  return doc.all().flatMap((e) => (e.kind === 'text' ? [{ y: e.y, x: e.x, text: e.text }] : e.kind === 'link' ? [{ y: e.y, x: e.x, text: e.label }] : []))
    .sort((a, b) => a.y - b.y || a.x - b.x).map((e) => e.text.trim()).filter(Boolean).join('\n');
}

/** Strokes as the student sees them, on a page that has been turned. */
export function upright(strokes: readonly Stroke[], { width, height, turned }: Turned): Stroke[] {
  if (!turned) return [...strokes];
  return strokes.map((s) => {
    const points = s.points.slice();
    for (let i = 0; i < points.length; i += STRIDE) {
      const [x, y] = [points[i]!, points[i + 1]!];
      [points[i], points[i + 1]] = turned === 90 ? [height - y, x] : turned === 180 ? [width - x, height - y] : [y, width - x];
    }
    return { ...s, points };
  });
}
/** And a box back to where it is on the page itself. */
function back(b: Rect, { width, height, turned }: Turned): Rect {
  switch (turned) {
    case 90: return { x: b.y, y: height - b.x - b.width, width: b.height, height: b.width };
    case 180: return { x: width - b.x - b.width, y: height - b.y - b.height, width: b.width, height: b.height };
    case 270: return { x: width - b.y - b.height, y: b.x, width: b.height, height: b.width };
    default: return b;
  }
}

/** Splits writing that is taller than `most` between two lines, so that a long page can be read a piece at a time. */
export function bands(strokes: readonly Stroke[], most: number): Stroke[][] {
  const lines = inkLines(strokes).map((l) => l.reduce<Rect | null>((all, b) => union(all, b), null)!);
  const cuts: number[] = [];
  let top = lines[0]?.y ?? 0;
  for (const [i, l] of lines.entries()) {
    if (i && l.y + l.height - top > most) {
      cuts.push((lines[i - 1]!.y + lines[i - 1]!.height + l.y) / 2);
      top = l.y;
    }
  }
  const out: Stroke[][] = Array.from({ length: cuts.length + 1 }, () => []);
  for (const s of strokes) {
    const b = bounds(s);
    out[cuts.filter((c) => b.y + b.height / 2 > c).length]!.push(s);
  }
  return out.filter((b) => b.length);
}

const middle = (list: number[]) => list.sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;

/** Lines of handwriting from top to bottom, each with the boxes of its strokes from left to right. */
export function inkLines(strokes: readonly Stroke[]): Rect[][] {
  const boxes = strokes.map(bounds);
  if (!boxes.length) return [];
  const usual = middle(boxes.map((b) => b.height));
  const at = (b: Rect) => b.y + b.height / 2;
  // Dots and dashes say little about where a line is, and a tall bracket or drawing would join two.
  const telling = boxes.filter((b) => b.height >= usual * 0.5 && b.height <= usual * 3).sort((a, b) => at(a) - at(b));
  const lines: { from: number; to: number; boxes: Rect[] }[] = [];
  for (const b of telling) {
    const last = lines.at(-1);
    if (last && at(b) - last.to <= usual * 0.7) last.to = at(b);
    else lines.push({ from: at(b), to: at(b), boxes: [] });
  }
  const away = (l: { from: number; to: number }, y: number) => Math.max(l.from - y, y - l.to, 0);
  for (const b of boxes) lines.reduce((best, l) => (away(l, at(b)) < away(best, at(b)) ? l : best), lines[0]!).boxes.push(b);
  return lines.filter((l) => l.boxes.length).map((l) => l.boxes.sort((a, b) => a.x - b.x));
}

/** Cuts a line of strokes into this many words, at its widest gaps. Fewer when it has fewer gaps. */
function cut(line: readonly Rect[], count: number): Rect[] {
  const gaps: { before: number; size: number }[] = [];
  let right = line[0]!.x + line[0]!.width;
  for (let i = 1; i < line.length; i++) {
    const size = line[i]!.x - right;
    if (size > 0) gaps.push({ before: i, size });
    right = Math.max(right, line[i]!.x + line[i]!.width);
  }
  const cuts = gaps.sort((a, b) => b.size - a.size).slice(0, count - 1).map((g) => g.before).sort((a, b) => a - b);
  return [...cuts, line.length].map((end, i) => line.slice(i ? cuts[i - 1]! : 0, end).reduce<Rect | null>((all, b) => union(all, b), null)!);
}

export interface WordBox {
  text: string;
  box: Rect;
  /** Only the line is sure, not the place in it. */
  rough: boolean;
}

/** Lines of what was read, without the signs that only say how it looks, and without descriptions of drawings. */
const plainLines = (text: string) =>
  text.split('\n').map((l) => l.replace(/^\s*(?:#{1,6}\s|[-*+]\s|>\s?)+/, '').replace(/\*\*|__|`/g, '').replace(/\((?:diagram|drawing|sketch|graph|picture)[^)]*\)/gi, '').trim()).filter((l) => /[\p{L}\p{N}]/u.test(l));

/**
 * Where each word that was read is on the page. A reader that only gives text does not say, so this lines the text up
 * with the ink: line for line when there are as many, otherwise by how much fits on each.
 */
export function placeWords(text: string, strokes: readonly Stroke[], page?: Turned): WordBox[] {
  if (page?.turned) return placeWords(text, upright(strokes, page)).map((w) => ({ ...w, box: back(w.box, page) }));
  const ink = inkLines(strokes);
  const read = plainLines(text).map((l) => l.split(/\s+/));
  if (!ink.length || !read.length) return [];
  const widthOf = (line: readonly Rect[]) => Math.max(...line.map((b) => b.x + b.width)) - line[0]!.x;
  let rows: string[][] = read;
  const even = read.length === ink.length;
  if (!even) {
    const words = read.flat();
    const total = ink.reduce((s, l) => s + widthOf(l), 0) || 1;
    const each = total / words.reduce((s, w) => s + w.length + 1, 0);
    rows = ink.map(() => []);
    let [row, used, start] = [0, 0, 0];
    for (const w of words) {
      const size = (w.length + 1) * each;
      while (row < ink.length - 1 && used + size / 2 > start + widthOf(ink[row]!)) start += widthOf(ink[row++]!);
      rows[row]!.push(w);
      used += size;
    }
  }
  return rows.flatMap((words, i) => {
    if (!words.length) return [];
    const boxes = cut(ink[i]!, words.length);
    const whole = ink[i]!.reduce<Rect | null>((all, b) => union(all, b), null)!;
    const sure = even && boxes.length === words.length;
    return words.map((word, j) => ({ text: word, box: sure ? boxes[j]! : whole, rough: !sure }));
  });
}
