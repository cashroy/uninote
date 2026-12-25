import 'fake-indexeddb/auto';
import { type Database, newId, openDatabase } from '@uninote/core';
import { loadDoc, PageSession } from '@uninote/ink';
import { writePages } from '@uninote/ink/sample';
import { expect, it } from 'vitest';
import { deleteItems, moveItems } from '../src/features/papers/items';
import { addPage, copyPage, createNotebook, listPages, movePage, removePage, turnPage } from '../src/features/ink/notebooks';

const look = { template: 'grid', colour: 'cream', landscape: true } as const;
async function make() {
  const db: Database = await openDatabase({ name: newId() });
  const paper = await db.papers.create({ name: 'COMPX101', title: '', colour: 'blue', order: 1, archivedAt: null } as never);
  const id = await createNotebook(db, { paperId: paper.id, week: 6, title: '  ', layout: 'pages', ...look });
  const item = (await db.items.get(id))!;
  const notebook = (await db.notebooks.get(item.notebookId!))!;
  const pages = () => listPages(db, notebook.id);
  return { db, paper, item, notebook, pages };
}

it('sits in a paper and week like anything else', async () => {
  const { item, paper, pages } = await make();
  expect(item).toMatchObject({ paperId: paper.id, week: 6, title: 'Handwriting', type: 'notebook' });
  expect(await pages()).toMatchObject([{ template: 'grid', colour: 'cream', width: 842, height: 595 }]);
});

it('adds, moves, turns, copies and removes pages', async () => {
  const { db, notebook, pages } = await make();
  const [first] = await pages();
  const last = await addPage(db, notebook, await pages(), 0);
  const middle = await addPage(db, notebook, await pages(), 0, { template: 'maths', colour: 'white', landscape: false });
  const front = await addPage(db, notebook, await pages(), -1);
  const ids = async () => (await pages()).map((p) => p.id);
  expect(await ids()).toEqual([front, first!.id, middle, last]);
  await movePage(db, await pages(), 0, 3);
  expect(await ids()).toEqual([first!.id, middle, last, front]);
  await movePage(db, await pages(), 2, 1);
  expect(await ids()).toEqual([first!.id, last, middle, front]);
  await movePage(db, await pages(), 3, 0);
  expect(await ids()).toEqual([front, first!.id, last, middle]);
  await movePage(db, await pages(), 0, 9);
  expect(await ids()).toEqual([front, first!.id, last, middle]);
  await turnPage(db, notebook, (await pages())[0]!);
  expect((await pages())[0]!.turned).toBe(90);

  const session = await PageSession.open(db, first!.id);
  session.doc.change(writePages({ words: 5 })[0]!);
  await session.close();
  const copy = await copyPage(db, await pages(), 1);
  expect(await ids()).toEqual([front, first!.id, copy, last, middle]);
  const [a, b] = [await loadDoc(db, first!.id), await loadDoc(db, copy)];
  expect(b.size).toBe(a.size);
  expect(b.all()[0]!.id).not.toBe(a.all()[0]!.id);

  const undo = await removePage(db, first!.id);
  expect(await ids()).toEqual([front, copy, last, middle]);
  await undo();
  expect(await ids()).toEqual([front, first!.id, copy, last, middle]);
  expect((await loadDoc(db, first!.id)).size).toBe(a.size);
});

it('moves, goes and comes back with its item, and its writing is untouched', async () => {
  const { db, item, notebook, pages } = await make();
  const [page] = await pages();
  const s = await PageSession.open(db, page!.id);
  s.doc.change(writePages({ words: 3 })[0]!);
  await s.close();
  const size = (await loadDoc(db, page!.id)).size;
  const other = await db.papers.create({ name: 'STATS111', title: '', colour: 'red', order: 2, archivedAt: null } as never);
  await moveItems(db, [item.id], { paperId: other.id });
  expect((await db.notebooks.get(notebook.id))!.paperId).toBe(other.id);
  const undo = await deleteItems(db, [item.id]);
  expect(await db.notebooks.get(notebook.id)).toBeUndefined();
  await undo();
  expect((await db.notebooks.get(notebook.id))!.paperId).toBe(other.id);
  expect((await loadDoc(db, page!.id)).size).toBe(size);
});
