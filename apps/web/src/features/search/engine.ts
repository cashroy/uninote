import { allowance, distance, wordsOf } from './words';

/**
 * A full-text index held in memory, built for one job: a student's library on their own device.
 *
 * Most of it is one block of typed arrays (`Base`), which loads from disk in a moment. Changes since
 * then sit in a small map (`fresh`) until `compact()` folds them in. Each posting packs a page number
 * and how often the word is on that page into 32 bits.
 */
export interface Hit {
  source: string;
  /** From 1. */
  page: number;
  score: number;
}

export interface SavedIndex {
  format: number;
  /** Sorted, joined with a line break. */
  words: string;
  /** Where each word's postings start, plus one more for the end. */
  starts: Uint32Array;
  postings: Uint32Array;
  sources: { id: string; version: string }[];
  /** For each indexed page: its source, its page number and its length in words. */
  pageSource: Uint32Array;
  pageNumber: Uint32Array;
  pageLength: Uint32Array;
}

export const INDEX_FORMAT = 1;
const COUNT_BITS = 8;
const COUNT_MASK = 255;
/** BM25: how fast repeats stop helping, and how much long pages are held back. */
const K = 1.2;
const B = 0.5;
/** A typed word shorter than this must be in full, unless it is the last one. */
const PREFIX_MIN = 3;
const MAX_VARIANTS = 400;

const EMPTY: SavedIndex = {
  format: INDEX_FORMAT, words: '', starts: new Uint32Array(1), postings: new Uint32Array(0), sources: [],
  pageSource: new Uint32Array(0), pageNumber: new Uint32Array(0), pageLength: new Uint32Array(0),
};

export class SearchIndex {
  private words: string[];
  private base: SavedIndex;
  private fresh = new Map<string, number[]>();
  private sources: { id: string; version: string; live: boolean }[];
  private byId = new Map<string, number>();
  private pageSource: number[];
  private pageNumber: number[];
  private pageLength: number[];
  private totalLength = 0;
  private freshPostings = 0;
  private deadPages = 0;

  constructor(saved: SavedIndex = EMPTY) {
    this.base = saved;
    this.words = saved.words ? saved.words.split('\n') : [];
    this.sources = saved.sources.map((s) => ({ ...s, live: true }));
    this.sources.forEach((s, i) => this.byId.set(s.id, i));
    this.pageSource = Array.from(saved.pageSource);
    this.pageNumber = Array.from(saved.pageNumber);
    this.pageLength = Array.from(saved.pageLength);
    for (const n of this.pageLength) this.totalLength += n;
  }

  get pages() {
    return this.pageSource.length - this.deadPages;
  }
  /** Changes not yet folded in. */
  get pending() {
    return this.freshPostings + this.deadPages * 50;
  }
  version(source: string): string | undefined {
    const at = this.byId.get(source);
    return at === undefined ? undefined : this.sources[at]!.version;
  }
  ids(): string[] {
    return [...this.byId.keys()];
  }

  /** Adds a source, or replaces it. `version` is anything that changes when the text does. */
  put(id: string, version: string, pages: readonly string[]) {
    this.remove(id);
    const source = this.sources.push({ id, version, live: true }) - 1;
    this.byId.set(id, source);
    pages.forEach((text, i) => {
      const words = wordsOf(text);
      if (!words.length) return;
      const doc = this.pageSource.push(source) - 1;
      this.pageNumber.push(i + 1);
      this.pageLength.push(words.length);
      this.totalLength += words.length;
      const counts = new Map<string, number>();
      for (const w of words) counts.set(w, (counts.get(w) ?? 0) + 1);
      for (const [word, count] of counts) {
        const posting = ((doc << COUNT_BITS) | Math.min(count, COUNT_MASK)) >>> 0;
        const list = this.fresh.get(word);
        if (list) list.push(posting);
        else this.fresh.set(word, [posting]);
      }
      this.freshPostings += counts.size;
    });
  }

  remove(id: string) {
    const source = this.byId.get(id);
    if (source === undefined) return;
    this.byId.delete(id);
    this.sources[source]!.live = false;
    for (let doc = 0; doc < this.pageSource.length; doc++) {
      if (this.pageSource[doc] !== source) continue;
      this.deadPages++;
      this.totalLength -= this.pageLength[doc]!;
    }
  }

  /**
   * Finds pages. With `all`, every word must be on the page, as when searching. Without it, pages with
   * more of the rarer words come first, as when looking for what answers a question.
   */
  search(typed: readonly string[], options: { all: boolean; allow?: (source: string) => boolean; limit: number; openEnded?: boolean }): Hit[] {
    const words = [...new Set(typed)].slice(0, 32);
    if (!words.length || !this.pages) return [];
    const average = this.totalLength / this.pages;
    const allowed = this.sources.map((s) => s.live && (options.allow?.(s.id) ?? true));
    let scores: Map<number, number> | undefined;
    // Rarest first, so that there is less to look through for the others.
    const each = words
      .map((w) => this.variants(w, options.openEnded !== false && w === words[words.length - 1]))
      .sort((a, b) => a.size - b.size);
    for (const { lists, size } of each) {
      const weight = Math.log(1 + (this.pages - Math.min(size, this.pages) + 0.5) / (size + 0.5));
      const found = new Map<number, number>();
      for (const { postings, close } of lists) {
        for (let i = 0; i < postings.length; i++) {
          const posting = postings[i]!;
          const doc = posting >>> COUNT_BITS;
          if (!allowed[this.pageSource[doc]!] || (options.all && scores && !scores.has(doc))) continue;
          const count = posting & COUNT_MASK;
          const score = close * weight * ((count * (K + 1)) / (count + K * (1 - B + (B * this.pageLength[doc]!) / average)));
          if (score > (found.get(doc) ?? 0)) found.set(doc, score);
        }
      }
      if (options.all) {
        for (const [doc, score] of found) found.set(doc, score + (scores?.get(doc) ?? 0));
        scores = found;
        if (!found.size) return [];
      } else {
        scores ??= new Map();
        for (const [doc, score] of found) scores.set(doc, score + (scores.get(doc) ?? 0));
      }
    }
    return [...(scores ?? [])]
      .sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .slice(0, options.limit)
      .map(([doc, score]) => ({ source: this.sources[this.pageSource[doc]!]!.id, page: this.pageNumber[doc]!, score }));
  }

  /** The words in the library that a typed word may mean, with their postings. */
  private variants(typed: string, last: boolean): { lists: { postings: ArrayLike<number>; close: number }[]; size: number } {
    const lists: { postings: ArrayLike<number>; close: number }[] = [];
    let size = 0;
    const add = (postings: ArrayLike<number> | undefined, close: number) => {
      if (!postings?.length) return;
      lists.push({ postings, close });
      size += postings.length;
    };
    const start = lowerBound(this.words, typed);
    if (this.words[start] === typed) add(this.basePostings(start), 1);
    add(this.fresh.get(typed), 1);
    if (typed.length >= PREFIX_MIN || (last && typed.length > 1)) {
      for (let i = this.words[start] === typed ? start + 1 : start; i < this.words.length && this.words[i]!.startsWith(typed); i++) {
        add(this.basePostings(i), 0.7);
        if (lists.length > MAX_VARIANTS) break;
      }
      for (const [word, postings] of this.fresh) if (word !== typed && word.startsWith(typed)) add(postings, 0.7);
    }
    const max = allowance(typed);
    // Looking for typing mistakes means reading the whole word list, so only when little was found.
    if (max && size < 3) {
      const near = (word: string) => {
        if (word.length < typed.length - max || word.charCodeAt(0) !== typed.charCodeAt(0)) return 0;
        const d = Math.min(distance(typed, word, max), last && word.length > typed.length + max ? distance(typed, word.slice(0, typed.length), max) + 0.5 : 99);
        return d > 0 && d <= max + 0.5 ? 0.4 / d : 0;
      };
      const [from, to] = [lowerBound(this.words, typed[0]!), lowerBound(this.words, `${typed[0]!}\uffff`)];
      for (let i = from; i < to; i++) {
        const close = near(this.words[i]!);
        if (close) add(this.basePostings(i), close);
      }
      for (const [word, postings] of this.fresh) {
        const close = near(word);
        if (close) add(postings, close);
      }
    }
    return { lists, size };
  }

  private basePostings(word: number): Uint32Array {
    return this.base.postings.subarray(this.base.starts[word]!, this.base.starts[word + 1]!);
  }

  /** Folds changes in and drops what was removed. Returns the block to keep on disk. */
  compact(): SavedIndex {
    const sourceMap = new Map<number, number>();
    const sources: SavedIndex['sources'] = [];
    this.sources.forEach((s, i) => {
      if (!s.live) return;
      sourceMap.set(i, sources.length);
      sources.push({ id: s.id, version: s.version });
    });
    const docMap = new Int32Array(this.pageSource.length).fill(-1);
    const kept: number[] = [];
    this.pageSource.forEach((source, doc) => {
      if (sourceMap.has(source)) docMap[doc] = kept.push(doc) - 1;
    });
    const added = [...this.fresh.keys()].sort();
    const words: string[] = [];
    const starts: number[] = [];
    const postings = new Uint32Array(this.base.postings.length + this.freshPostings);
    let at = 0;
    const copy = (list: ArrayLike<number>) => {
      for (let i = 0; i < list.length; i++) {
        const doc = docMap[list[i]! >>> COUNT_BITS]!;
        if (doc >= 0) postings[at++] = ((doc << COUNT_BITS) | (list[i]! & COUNT_MASK)) >>> 0;
      }
    };
    for (let i = 0, j = 0; i < this.words.length || j < added.length; ) {
      const [a, b] = [this.words[i], added[j]];
      const word = b === undefined || (a !== undefined && a <= b) ? a! : b;
      const from = at;
      if (a === word) copy(this.basePostings(i++));
      if (b === word) {
        copy(this.fresh.get(word)!);
        j++;
      }
      if (at === from) continue;
      words.push(word);
      starts.push(from);
    }
    starts.push(at);
    const saved: SavedIndex = {
      format: INDEX_FORMAT, words: words.join('\n'), starts: Uint32Array.from(starts), postings: postings.slice(0, at), sources,
      pageSource: Uint32Array.from(kept, (d) => sourceMap.get(this.pageSource[d]!)!),
      pageNumber: Uint32Array.from(kept, (d) => this.pageNumber[d]!),
      pageLength: Uint32Array.from(kept, (d) => this.pageLength[d]!),
    };
    Object.assign(this, new SearchIndex(saved));
    return saved;
  }
}

/** The first place in a sorted list that is not before `word`. */
function lowerBound(list: readonly string[], word: string): number {
  let [low, high] = [0, list.length];
  while (low < high) {
    const mid = (low + high) >> 1;
    if (list[mid]! < word) low = mid + 1;
    else high = mid;
  }
  return low;
}
