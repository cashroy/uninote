import type { InkPage, Reader } from '@uninote/core';
import { plainText } from '../search/text/split';

/** The words on handwritten pages, for search and for AI answers. Kept apart from the drawing code, which is large. */

type Words = Pick<InkPage, 'id' | 'position' | 'docPage' | 'typed' | 'reading' | 'updatedAt'>;

const order = (a: Words, b: Words) => a.position - b.position || (a.id < b.id ? -1 : 1);
export const inkText = ({ typed, reading }: Pick<InkPage, 'typed' | 'reading'>): string => [typed, plainText(reading?.text ?? '')].filter(Boolean).join('\n');

/** Pages by notebook, in order. */
export function byNotebook(pages: readonly InkPage[]): Map<string, InkPage[]> {
  const all = new Map<string, InkPage[]>();
  for (const p of pages) {
    const list = all.get(p.notebookId);
    if (list) list.push(p);
    else all.set(p.notebookId, [p]);
  }
  for (const list of all.values()) list.sort(order);
  return all;
}

/** Changes when any of the words do, or when pages come, go or move. */
export const wordsVersion = (pages: readonly Words[]) => `${pages.length}/${pages.reduce((last, p) => (p.updatedAt > last ? p.updatedAt : last), '')}`;

/** The page of a document that writing belongs to. A student's own page counts with the page before it. */
export const docPageOf = (pages: readonly Words[], index: number): number => pages.slice(0, index + 1).findLast((p) => p.docPage)?.docPage ?? 1;

export async function readInkPages(db: Pick<Reader, 'inkPages'>, notebookId: string): Promise<InkPage[]> {
  return (await db.inkPages.list({ where: { notebookId } })).sort(order);
}

/** Adds what was written on a document to the words of its pages. */
export function withInk(pages: readonly string[], ink: readonly InkPage[]): string[] {
  const out = [...pages];
  for (const [i, p] of ink.entries()) {
    const text = inkText(p);
    if (!text) continue;
    const at = docPageOf(ink, i) - 1;
    while (out.length <= at) out.push('');
    out[at] = [out[at], text].filter(Boolean).join('\n');
  }
  return out;
}
