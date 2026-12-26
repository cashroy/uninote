import 'fake-indexeddb/auto';
import { openDatabase } from '@uninote/core';
import { expect, it } from 'vitest';
import { docPageOf, readInkPages, withInk, wordsVersion } from '../src/features/ink/words';
import { readItemText } from '../src/features/search/passages';

it('gives the words of notebooks and of writing on documents to search and AI', async () => {
  const db = await openDatabase({ name: 'ink-words' });
  const paper = await db.papers.create({ name: 'BIOL 101', title: '', colour: 'blue', position: 1 } as never);
  const notebook = await db.notebooks.create({ paperId: paper.id });
  const size = { width: 595, height: 842 };
  const one = await db.inkPages.create({ notebookId: notebook.id, position: 1, ...size });
  await db.inkPages.create({ notebookId: notebook.id, position: 2, ...size, typed: 'Lab at four' });
  const item = await db.items.create({ paperId: paper.id, title: 'Cells', type: 'notebook', kind: 'note', notebookId: notebook.id } as never);
  const version = wordsVersion(await readInkPages(db, notebook.id));
  expect(await readItemText(db, item.id)).toEqual({ state: 'done', unit: 'page', pages: ['', 'Lab at four'] });
  await db.inkPages.update(one.id, { reading: { text: '# Mitosis\n\n- **four** phases', ink: '1.a', at: 1 } });
  expect((await readItemText(db, item.id))!.pages[0]).toBe('Mitosis\n\nfour phases');
  expect(wordsVersion(await readInkPages(db, notebook.id))).not.toBe(version);
  db.close();
});

it('puts own pages with the document page before them', () => {
  const page = (position: number, docPage: number | null, typed: string) => ({ id: String(position), position, docPage, typed, reading: null, updatedAt: '' }) as never;
  const ink = [page(0.5, null, 'first'), page(2, 2, 'on two'), page(2.5, null, 'own')];
  expect(withInk(['a', 'b', 'c'], ink)).toEqual(['a\nfirst', 'b\non two\nown', 'c']);
  expect(withInk([], ink)).toEqual(['first', 'on two\nown']);
  expect(docPageOf(ink, 2)).toBe(2);
});
