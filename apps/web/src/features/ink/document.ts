import type { InkPage, Item, Notebook, Writer } from '@uninote/core';
import type { Rect, Under } from '@uninote/ink';
import { createContext, useContext } from 'react';
import type { DocumentPages } from '../viewer/pages';

/**
 * Writing on a document. It is kept like a notebook: one `notebooks` record with `itemId`, and one `inkPages` record for
 * each page written on, with `docPage`. Their ids are made from the item's, so two devices that both start writing
 * offline make the same records, and everything joins up. A record is only made once there is ink for it.
 */
export const notebookIdOf = (itemId: string) => `${itemId}-ink`;
export const pageIdOf = (itemId: string, docPage: number) => `${itemId}-ink-${docPage}`;

const LOOK = { template: 'blank', colour: 'white' } as const;
const NEW = { createdAt: 0, updatedAt: '' as Notebook['updatedAt'], deviceId: '', deletedAt: null };

export const blankNotebook = (item: Item): Notebook => ({ ...NEW, id: notebookIdOf(item.id), paperId: item.paperId, itemId: item.id, layout: 'pages', ...LOOK });

/** Every page of the document, written on or not, with the student's own pages between them. */
export function layPages(itemId: string, sizes: DocumentPages['sizes'], stored: readonly InkPage[]): InkPage[] {
  const known = new Map(stored.map((p) => [p.id, p]));
  const pages = sizes.map(({ width, height }, i): InkPage => {
    const id = pageIdOf(itemId, i + 1);
    const page = known.get(id);
    known.delete(id);
    return { ...NEW, notebookId: notebookIdOf(itemId), turned: 0, partsWhenDeleted: null, typed: '', reading: null, ...page, id, position: i + 1, docPage: i + 1, ...LOOK, width, height };
  });
  return [...pages, ...known.values()].sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : 1));
}

export async function ensureNotebook(tx: Writer, itemId: string): Promise<void> {
  const paperId = (await tx.items.get(itemId))?.paperId ?? null;
  await tx.notebooks.put(notebookIdOf(itemId), { paperId, itemId, layout: 'pages', ...LOOK });
}
/** Makes the records that ink on this page needs. Does nothing the second time. */
export async function ensurePage(tx: Writer, itemId: string, page: InkPage): Promise<void> {
  await ensureNotebook(tx, itemId);
  if (page.docPage === null) return;
  const { id, position, width, height, docPage } = page;
  await tx.inkPages.put(id, { notebookId: notebookIdOf(itemId), position, width, height, docPage, ...LOOK });
}

/** The document being written on, for the parts of the editor that show its pages. Null in a notebook. */
export interface Written {
  itemId: string;
  unit: DocumentPages['unit'];
  total: number;
  under: Under;
  /** The document's own page as a picture. Null for a page of the student's own. */
  picture(page: Pick<InkPage, 'id'>, area: Rect, scale: number, o?: { signal?: AbortSignal; hold?: () => boolean }): Promise<HTMLCanvasElement | null>;
  /** The file itself, for a copy with the writing in it. */
  blob: Blob;
  pdf: boolean;
}
export const DocumentContext = createContext<Written | null>(null);
export const useDocument = () => useContext(DocumentContext);

export function written(itemId: string, blob: Blob, pages: DocumentPages): Written {
  const numbers = new Map(pages.sizes.map((_, i) => [pageIdOf(itemId, i + 1), i + 1]));
  const picture: Written['picture'] = async ({ id }, area, scale, o) => {
    const n = numbers.get(id);
    return n ? pages.picture(n, area, scale, o) : null;
  };
  return {
    itemId, blob, picture, unit: pages.unit, total: pages.sizes.length, pdf: pages.unit === 'page',
    under: { has: (id) => numbers.has(id), render: (id, area, scale, o) => picture({ id }, area, scale, o) },
  };
}

/** How a page is named to the student: `Page 3 of 12`, `Slide 3 of 12`, or `Your page after slide 3`. */
export function placeName(pages: readonly InkPage[], index: number, doc: Pick<Written, 'unit' | 'total'> | null): string {
  if (!doc) return `Page ${index + 1} of ${pages.length}`;
  const name = doc.unit === 'slide' ? 'Slide' : 'Page';
  const page = pages[index];
  if (page?.docPage) return `${name} ${page.docPage} of ${doc.total}`;
  const before = pages.slice(0, index).findLast((p) => p.docPage);
  return before ? `Your page after ${name.toLowerCase()} ${before.docPage}` : 'Your page at the start';
}
