import { closeness, plain, wordsIn } from './words';

export interface Snippet {
  text: string;
  /** Parts of `text` to pick out, as start and end. */
  marks: [start: number, end: number][];
}

const LENGTH = 110;

/** The stretch of a page that best shows why it was found, and the words to look for when it opens. */
export function makeSnippet(page: string, typed: readonly string[]): { snippet: Snippet; passage: string } | undefined {
  const cache = new Map<string, number>();
  const close = (word: string) => {
    let best = cache.get(word);
    if (best === undefined) cache.set(word, (best = Math.max(0, ...typed.map((t) => closeness(t, word)))));
    return best;
  };
  const all = wordsIn(page);
  const strong = all.some((w) => close(w.text) >= 0.8);
  // Near misses are only worth showing when nothing better is on the page.
  const found = all.flatMap((w) => {
    const score = close(w.text);
    return score > 0 && (!strong || score >= 0.8 || typed.length > 1) ? [{ ...w, score }] : [];
  });
  if (!found.length) return undefined;
  let best = { from: 0, to: 0, score: -1 };
  for (let from = 0; from < found.length; from++) {
    const seen = new Set<string>();
    let score = 0;
    let to = from;
    for (; to < found.length && found[to]!.end - found[from]!.start <= LENGTH; to++) {
      const { text, score: s } = found[to]!;
      score += seen.has(text) ? s * 0.1 : s;
      seen.add(text);
    }
    if (score > best.score + 0.001) best = { from, to: to - 1, score };
  }
  const [first, last] = [found[best.from]!, found[best.to]!];
  // Short, because a phone shows about 45 letters before it runs out of room.
  let start = Math.max(0, first.start - 28);
  if (start > 0) start = Math.min(first.start, page.indexOf(' ', start) + 1 || first.start);
  const line = page.lastIndexOf('\n', first.start - 1) + 1;
  if (line > start) start = line;
  let end = Math.min(page.length, Math.max(last.end + 40, start + LENGTH));
  if (end < page.length) end = Math.max(last.end, page.lastIndexOf(' ', end));
  const lead = start > 0 && line !== start ? '…' : '';
  const text = lead + page.slice(start, end).replace(/\s/g, ' ') + (end < page.length ? '…' : '');
  const marks = found.slice(best.from, best.to + 1).map((w): [number, number] => [w.start - start + lead.length, w.end - start + lead.length]);
  // What the viewer looks for: the words as they stand when they sit together, otherwise the first.
  const together = page.slice(first.start, last.end);
  const whole = best.to > best.from && together.length <= 80 && !together.includes('\n') && best.to - best.from + 1 === wordsIn(together).length;
  return { snippet: { text, marks }, passage: whole ? together : page.slice(first.start, first.end) };
}

/** Where a passage is in a longer text, forgiving spacing, case and accents. */
export function locate(text: string, passage: string): [start: number, end: number] | undefined {
  const wanted = wordsIn(passage).map((w) => plain(w.text));
  if (!wanted.length) return undefined;
  const words = wordsIn(text);
  for (let i = 0; i + wanted.length <= words.length; i++) {
    if (wanted.every((w, j) => words[i + j]!.text === w)) return [words[i]!.start, words[i + wanted.length - 1]!.end];
  }
  return undefined;
}
