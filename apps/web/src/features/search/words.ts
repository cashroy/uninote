/** Lowercase, without accents, one form for each letter. */
export const plain = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

const WORD = /[\p{L}\p{N}\p{M}]+/gu;
/** Scripts written without spaces. Each pair of characters counts as a word. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
const MAX_WORD = 40;

export interface Word {
  text: string;
  start: number;
  end: number;
}

/** The words in a text, and where they are in it. */
export function wordsIn(text: string): Word[] {
  const out: Word[] = [];
  for (const match of text.matchAll(WORD)) {
    const [raw] = match;
    const at = match.index;
    if (UNSPACED.test(raw)) {
      const chars = [...raw];
      let start = at;
      for (let i = 0; i < Math.max(1, chars.length - 1); i++) {
        const pair = chars.slice(i, i + 2).join('');
        out.push({ text: plain(pair), start, end: start + pair.length });
        start += chars[i]!.length;
      }
    } else {
      out.push({ text: plain(raw).slice(0, MAX_WORD), start: at, end: at + raw.length });
    }
  }
  return out;
}

export const wordsOf = (text: string): string[] => wordsIn(text).map((w) => w.text);

/** How many typing mistakes to forgive in a word. Short words must be right, or everything matches. */
export const allowance = (word: string): number => (/\d/.test(word) || word.length < 4 ? 0 : word.length < 8 ? 1 : 2);

/** Typing mistakes between two words (a swap of neighbours is one), or `max + 1` when there are more. */
export function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const same = a.charCodeAt(i - 1) === b.charCodeAt(j - 1);
      let d = Math.min(last[j]! + 1, row[j - 1]! + 1, last[j - 1]! + (same ? 0 : 1));
      if (i > 1 && j > 1 && a.charCodeAt(i - 1) === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === b.charCodeAt(j - 1)) d = Math.min(d, before[j - 2]! + 1);
      row.push(d);
      if (d < best) best = d;
    }
    if (best > max) return max + 1;
    before = last;
    last = row;
  }
  return last[b.length]!;
}

/** How well a word in a text answers a typed word: 1 is the same, 0 is not at all. */
export function closeness(typed: string, word: string): number {
  if (word === typed) return 1;
  if (word.startsWith(typed)) return 0.8;
  const max = allowance(typed);
  if (!max || word[0] !== typed[0]) return 0;
  // Someone may still be typing, so a mistake at the start of a longer word counts too.
  const whole = distance(typed, word, max);
  if (whole <= max) return 0.5 / whole;
  const start = word.length > typed.length + 1 ? distance(typed, word.slice(0, typed.length), max) : max + 1;
  return start <= max ? 0.3 / start : 0;
}

/** Scores a title. Every typed word must match one of its words. */
export function matchTitle(typed: readonly string[], title: string): number {
  const words = wordsOf(title);
  let total = 0;
  for (const t of typed) {
    let best = 0;
    for (const w of words) best = Math.max(best, closeness(t, w));
    if (!best) return 0;
    total += best;
  }
  return total / typed.length;
}

/** Common English words that say nothing about what a question is asking. */
export const STOP_WORDS = new Set(
  ('a about an and are as at be been but by can did do does for from had has have how i if in into is it its me my of on or our should so ' +
    'tell than that the their them then there these they this those to was we were what when where which who why will with would you your explain').split(' '),
);
