import type { Database, InkPage, Notebook, PageColour, PageTemplate, Reader } from '@uninote/core';
import { newId } from '@uninote/core';
import { ensureNotebook, ensurePage } from './document';
import { deletePage, loadDoc, PAGE_SIZES, PageDoc, without, writeSaves } from '@uninote/ink';

export interface PaperChoice {
  template: PageTemplate;
  colour: PageColour;
  landscape: boolean;
}

export const inOrder = (a: Pick<InkPage, 'position' | 'id'>, b: Pick<InkPage, 'position' | 'id'>) => a.position - b.position || (a.id < b.id ? -1 : 1);
export const listPages = async (db: Pick<Reader, 'inkPages'>, notebookId: string) => (await db.inkPages.list({ where: { notebookId } })).sort(inOrder);

const sizeOf = (landscape: boolean) => PAGE_SIZES[landscape ? 'landscape' : 'portrait'];

/** A notebook with its first page, and the item that puts it in a paper and week. Returns the item's id. */
export async function createNotebook(
  db: Database, { paperId, week, title, layout, template, colour, landscape }: { paperId: string; week: number | null; title: string; layout: Notebook['layout'] } & PaperChoice,
): Promise<string> {
  return db.write(async (tx) => {
    const notebook = await tx.notebooks.create({ paperId, layout, template, colour });
    await tx.inkPages.create({ notebookId: notebook.id, position: 1, template, colour, ...sizeOf(landscape) });
    const item = await tx.items.create({ paperId, week, title: title.trim() || 'Handwriting', type: 'notebook', kind: 'note', notebookId: notebook.id });
    return item.id;
  });
}

/** Room for a page after the one at `index`. -1 is before the first. */
export function positionAfter(pages: readonly InkPage[], index: number): number {
  const before = pages[index]?.position;
  const after = pages[index + 1]?.position;
  if (before === undefined) return after === undefined ? 1 : after - 1;
  return after === undefined ? before + 1 : (before + after) / 2;
}

/** Add a page after `index`, like that page unless told otherwise. */
export async function addPage(db: Database, notebook: Notebook, pages: readonly InkPage[], index: number, choice?: PaperChoice): Promise<string> {
  const like = pages[index] ?? pages[0];
  const { template, colour, width, height } = choice ? { ...choice, ...sizeOf(choice.landscape) } : like ?? { template: notebook.template, colour: notebook.colour, ...PAGE_SIZES.portrait };
  return db.write(async (tx) => {
    if (notebook.itemId) await ensureNotebook(tx, notebook.itemId);
    return (await tx.inkPages.create({ notebookId: notebook.id, position: positionAfter(pages, index), template, colour, width, height })).id;
  });
}

/** Put the page at `from` where the page at `to` is now. */
export async function movePage(db: Database, pages: readonly InkPage[], from: number, to: number): Promise<void> {
  const page = pages[from];
  if (!page || from === to || to < 0 || to >= pages.length) return;
  const rest = pages.filter((_, i) => i !== from);
  await db.inkPages.update(page.id, { position: positionAfter(rest, to - 1) });
}

export async function copyPage(db: Database, pages: readonly InkPage[], index: number): Promise<string> {
  const page = pages[index]!;
  const source = await loadDoc(db, page.id);
  const copy = new PageDoc();
  copy.change(source.all().map(without));
  const saves = copy.takeSaves();
  const id = newId();
  await db.write(async (tx) => {
    const { notebookId, template, colour, width, height, turned } = page;
    await tx.inkPages.create({ id, notebookId, template, colour, width, height, turned, position: positionAfter(pages, index) });
    if (saves.length) await writeSaves(tx, id, saves);
  });
  return id;
}

/** Returns a way to bring it back. */
export async function removePage(db: Database, id: string): Promise<() => Promise<unknown>> {
  await deletePage(db, id);
  return () => db.inkPages.restore(id);
}

export const turnPage = (db: Database, notebook: Notebook, page: InkPage) =>
  db.write(async (tx) => {
    if (notebook.itemId) await ensurePage(tx, notebook.itemId, page);
    await tx.inkPages.update(page.id, { turned: ((page.turned + 90) % 360) as InkPage['turned'] });
  });
