import type { Passage } from './types';

/**
 * Checks that a citation is real. The model must copy a few words from the source it names; they are
 * looked up in the text that was sent. What the student sees is always the document's own words.
 */

interface Folded {
  text: string;
  /** For each character, where it came from. */
  from: number[];
}

/** Lower case letters and digits, with one space for everything between. */
function fold(text: string): Folded {
  let out = '';
  const from: number[] = [];
  let at = 0;
  for (const char of text) {
    const plain = char.normalize('NFKC').toLowerCase();
    if (/[\p{L}\p{N}\p{M}]/u.test(plain)) {
      out += plain;
      for (let i = 0; i < plain.length; i++) from.push(at);
    } else if (out && !out.endsWith(' ') && !/['’\u00ad]/.test(char)) {
      out += ' ';
      from.push(at);
    }
    at += char.length;
  }
  if (out.endsWith(' ')) {
    out = out.slice(0, -1);
    from.pop();
  }
  return { text: out, from };
}

const NO_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Khmer}\p{Script=Lao}]/u;
/** Too little to prove anything: `the` is on every page. */
const enough = (words: string) => (NO_SPACES.test(words) ? words.length >= 5 : words.length >= 8 && words.includes(' '));

/** Where these words are in the text, ignoring case, spacing and punctuation. Whole words only. */
export function findQuote(text: string, quote: string): { start: number; end: number } | undefined {
  const page = fold(text);
  const whole = (at: number, length: number) =>
    NO_SPACES.test(page.text.slice(at, at + length)) || ((at === 0 || page.text[at - 1] === ' ') && (at + length === page.text.length || page.text[at + length] === ' '));
  let first: { start: number; end: number } | undefined;
  // A quote with a gap in it counts when every piece is there, in order.
  let after = 0;
  for (const piece of quote.split(/\.{3,}|…|\[\.*\]/)) {
    const wanted = fold(piece).text;
    if (!wanted) continue;
    if (!enough(wanted)) return undefined;
    let at = page.text.indexOf(wanted, after);
    while (at >= 0 && !whole(at, wanted.length)) at = page.text.indexOf(wanted, at + 1);
    if (at < 0) return undefined;
    after = at + wanted.length;
    const end = page.from[after - 1]! + 1;
    first ??= { start: page.from[at]!, end: /[%)°]/.test(text[end] ?? '') ? end + 1 : end };
  }
  return first;
}

export interface Citation {
  /** Which passage, from 0. */
  passage: number;
  itemId: string;
  page: number | null;
  /** Copied from the document, not from the model. */
  quote: string;
}

/** `S3`, `[s3]` or `3` as a place in the list, from 0. Undefined when there is no such source. */
export function sourceIndex(name: unknown, count: number): number | undefined {
  const n = Number(/^\W*s?\s*(\d{1,3})\W*$/i.exec(String(name ?? ''))?.[1]);
  return n >= 1 && n <= count ? n - 1 : undefined;
}

export function checkCitation(passages: readonly Passage[], claim: { source: unknown; quote: string }): Citation | undefined {
  const claimed = sourceIndex(claim.source, passages.length);
  // Naming the wrong source for real words is a small slip, and the words settle it.
  const order = [...(claimed === undefined ? [] : [claimed]), ...passages.keys()];
  for (const i of order) {
    const p = passages[i]!;
    const found = findQuote(p.text, claim.quote);
    if (found) return { passage: i, itemId: p.itemId, page: p.page, quote: p.text.slice(found.start, found.end).replace(/\s+/g, ' ').trim() };
  }
  return undefined;
}

export interface Answer {
  covered: boolean;
  parts: { text: string; sources: { source: string; quote: string }[] }[];
}
export interface CheckedAnswer {
  /** Each part has at least one citation that was found in the document. */
  parts: { text: string; citations: Citation[] }[];
  /** Said without a source that could be found. Show apart, and say so. */
  unsupported: string[];
}

export function checkAnswer(answer: Answer, passages: readonly Passage[]): CheckedAnswer {
  const out: CheckedAnswer = { parts: [], unsupported: [] };
  if (!answer.covered) return out;
  for (const part of answer.parts) {
    const citations: Citation[] = [];
    for (const claim of part.sources) {
      const found = checkCitation(passages, claim);
      if (found && !citations.some((c) => c.passage === found.passage && c.quote === found.quote)) citations.push(found);
    }
    if (citations.length) out.parts.push({ text: part.text, citations });
    else out.unsupported.push(part.text);
  }
  return out;
}
