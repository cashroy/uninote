import 'fake-indexeddb/auto';
import { type Database, type FileStore, type InkPage, type Item, newId, openDatabase, openFileStore } from '@uninote/core';
import { PageDoc, writeSaves } from '@uninote/ink';
import { beforeEach, expect, it, vi } from 'vitest';
import { heardOn, pageAt, secondsIn } from '../src/features/ink/heard';
import { findOnPage } from '../src/features/ink/Marks';
import { correct, look, readPage } from '../src/features/ink/reading';
import { makeTapeCards } from '../src/features/ink/tapeCards';
import { deleteItems } from '../src/features/papers/items';

// Node has no canvas. What matters here is what is kept, not how it looks.
vi.mock('@uninote/ink', async (load) => ({
  ...(await load<object>()),
  renderRegion: (_: unknown, __: unknown, area: object, ___: unknown, { revealed }: { revealed?: Set<string> } = {}) => ({
    width: 1, height: 1, toBlob: (done: (b: Blob) => void) => done(new Blob([JSON.stringify([area, [...(revealed ?? [])]])], { type: 'image/png' })),
  }),
}));

let db: Database;
let files: FileStore;
let item: Item;
let page: InkPage;
beforeEach(async () => {
  db = await openDatabase({ name: `tape-${newId()}` });
  files = await openFileStore(db);
  const paper = await db.papers.create({ name: 'CS101', colour: 'blue' } as never);
  const book = await db.notebooks.create({ paperId: paper.id });
  page = await db.inkPages.create({ notebookId: book.id, position: 1, width: 595, height: 842 });
  item = await db.items.create({ paperId: paper.id, title: 'Heaps', type: 'notebook', kind: 'note', notebookId: book.id } as never);
});
const tape = (y: number, at: number) => ({ kind: 'tape', layer: 0, at, colour: '#e0b040', x1: 100, y1: y, x2: 200, y2: y, width: 22 }) as const;
const save = (doc: PageDoc) => db.write((tx) => writeSaves(tx, page.id, doc.takeSaves()));
const make = () => makeTapeCards(db, files, { item, pages: [page], from: [page], doc: null, hidden: [false, false], signal: new AbortController().signal });

it('makes a card for each strip once, whatever happens to the strip or the card', async () => {
  const doc = new PageDoc();
  const [first, second] = doc.change([tape(100, 1_000_000), tape(300, 2_000_000)]);
  await save(doc);
  expect(await make()).toMatchObject({ added: 2, kept: 0 });
  expect(await make()).toMatchObject({ added: 0, kept: 2 });
  const cards = await db.cards.list();
  expect(cards).toHaveLength(2);
  expect(cards[0]!.front).toMatch(/^!\[Part of page 1 of 1, with tape over the answer\]\(uninote:files\/\w+\)$/);
  expect(cards[0]!.front).not.toBe(cards[0]!.back);
  expect(cards[0]!.source).toEqual({ itemId: item.id, page: 1, inkPage: page.id });

  // One is moved, which gives it a new id. The student has gone over it, and put the answer in words.
  const mine = cards.find((c) => c.id.includes('/100000'))!;
  await db.cards.update(mine.id, { back: 'Log n', reps: 3 } as never);
  doc.change([{ ...tape(500, 1_000_000) }], [first!.id]);
  await save(doc);
  expect(await make()).toMatchObject({ added: 0, kept: 2 });
  const moved = (await db.cards.get(mine.id))!;
  expect(moved).toMatchObject({ back: 'Log n', reps: 3 });
  expect(moved.front).not.toBe(mine.front);

  // One is deleted, and stays deleted. A new strip still makes a card.
  await db.cards.remove(cards.find((c) => c.id !== mine.id)!.id);
  doc.change([tape(700, 3_000_000)]);
  await save(doc);
  expect(await make()).toMatchObject({ added: 1, kept: 1 });
  expect(second).toBeDefined();

  // The whole deck is deleted and asked for again.
  const { itemId } = await make();
  await deleteItems(db, [itemId]);
  expect(await make()).toMatchObject({ itemId });
  expect((await db.items.get(itemId))!.type).toBe('deck');
  expect((await db.cards.get(mine.id))!.back).toBe('Log n');
});

it('reads the same ink only once, keeps corrections, and marks what is searched for', async () => {
  const doc = new PageDoc();
  const stroke = (x: number) => ({ kind: 'stroke', shape: 'free', layer: 0, at: 1_000_000 + x * 20, style: { tool: 'pen', colour: '#000000', width: 2 }, points: Float32Array.from([x, 100, 0.5, 0, 0, 0, x + 20, 115, 0.5, 0, 0, 50]) }) as never;
  doc.change([stroke(100), stroke(200)]);
  await save(doc);
  const run = vi.fn(() => Promise.resolve('Binary heaps'));
  // Pictures cannot be made smaller here either.
  vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error('none')));
  const read = async () => readPage(db, { run } as never, (await db.inkPages.get(page.id))!, new AbortController().signal);
  await db.inkPages.update(page.id, { reading: { text: 'Binary heaps', ink: (await look(db, page)).stamp, at: 5 } });
  await read();
  expect(run).not.toHaveBeenCalled();
  expect(await findOnPage(db, (await db.inkPages.get(page.id))!, 'heaps')).toHaveLength(1);
  expect(await findOnPage(db, (await db.inkPages.get(page.id))!, 'stacks')).toHaveLength(0);
  await correct(db, (await db.inkPages.get(page.id))!, 'Binary trees');
  const now = (await db.inkPages.get(page.id))!;
  expect(now.reading).toMatchObject({ text: 'Binary trees', edited: true });
  expect((await look(db, now)).unread).toBeNull();
  doc.change([stroke(300)]);
  await save(doc);
  expect((await look(db, now)).unread).toBe('changed');
  vi.unstubAllGlobals();
});

it('finds the moment of ink in whole, crashed, split and missing recordings', async () => {
  const heard = (recordingId: string, segment: number, from: number, seconds: number) => ({ recordingId, segment, from, to: from + 1000, seconds });
  await db.inkChunks.create({ pageId: page.id, startedAt: 1, heard: [heard('r1', 0, 1, 5), heard('r1', 1, 2, 4), heard('r2', 1, 3, 2), heard('gone', 0, 4, 1)] } as never);
  const base = { paperId: null, mime: 'audio/webm', recordedAt: 1, fileId: null, title: 'L' };
  // After a crash the first piece kept 60 seconds, and the second lands behind it.
  await db.recordings.create({ ...base, id: 'r1', durationSeconds: 90, parts: [{ segment: 0, at: 0, seconds: 60 }, { segment: 1, at: 60, seconds: 30 }] } as never);
  // This piece could not be joined, so it is a recording of its own.
  await db.recordings.create({ ...base, id: 'r2-1', recordedAt: 2, durationSeconds: 30 } as never);
  const found = await heardOn(db, [page]);
  expect(found.recordings.map((r) => r.id)).toEqual(['r1', 'r2-1']);
  expect(found.missing).toEqual(['gone']);
  const [r1, apart] = found.recordings;
  expect(found.stretches.map((s) => secondsIn(r1!, s))).toEqual([5, 64, null, null]);
  expect(secondsIn(apart!, found.stretches[2]!)).toBe(2);
  expect(pageAt(found.stretches, r1!, 70)).toBe(page.id);
  expect(pageAt(found.stretches, r1!, 1)).toBeNull();
});
