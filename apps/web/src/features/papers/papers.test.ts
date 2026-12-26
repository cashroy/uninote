import 'fake-indexeddb/auto';
import { type Database, FileStore, indexedDbBackend, newId, openDatabase } from '@uninote/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { guessFromName, guessFromText, titleFrom } from './guess';
import { addItem, deleteItems, emptyDeleted, listDeleted, moveItems, renameItem, restoreItems, restorePaper } from './items';
import { kindOptions, placeLabel } from './kinds';

describe('guessing from a name', () => {
  const pdf = (name: string) => guessFromName({ name, mime: '' });
  it.each([
    ['COMPX101_Lab5-wk06.pdf', 'lab', 6],
    ['Week 5 Lecture - Graph algorithms.pdf', 'slides', 5],
    ['Lecture03.pptx', 'slides', undefined],
    ['STATS111 2024 final exam.pdf', 'past-paper', null],
    ['Course Outline 2027.pdf', 'outline', null],
    ['Assignment 2 brief.docx', 'assignment', undefined],
    ['tut_wk3_solutions.pdf', 'tutorial', 3],
    ['Chapter 4 reading.pdf', 'reading', undefined],
    ['IMG_2041.HEIC', 'other', undefined],
    ['collaborative label.pdf', 'other', undefined],
    ['week99.pdf', 'other', undefined],
  ])('%s', (name, kind, week) => expect(pdf(name)).toEqual({ kind, week }));

  it('looks inside for what the name does not say', () => {
    expect(guessFromText(['Time allowed: 2 hours\nAnswer all questions'], 'pdf').kind).toBe('past-paper');
    expect(guessFromText(['Week 7\nWorking memory'], 'pdf').week).toBe(7);
    expect(guessFromText(['Some words about nothing much'], 'pdf')).toEqual({});
  });
  it('makes a name worth reading', () => {
    expect(titleFrom('Week_3__notes.pdf', '')).toBe('Week 3 notes');
    expect(titleFrom('main.py', '')).toBe('main.py');
  });
});

describe('changing items', () => {
  let db: Database;
  let files: FileStore;
  let [a, b] = ['', ''];
  beforeEach(async () => {
    db = await openDatabase({ name: `t-${newId()}` });
    files = new FileStore(db, [indexedDbBackend(db)]);
    a = (await db.papers.create({ name: 'A' })).id;
    b = (await db.papers.create({ name: 'B' })).id;
  });
  const add = async (text: string, paperId = a) => {
    const { file } = await files.add(new Blob([text]), `${text}.txt`);
    return db.write((tx) => addItem(tx, { paperId, type: 'file', title: text, fileId: file.id, week: 2 }));
  };

  it('keeps a file that a handwritten page still shows', async () => {
    const [drawn, spare] = [await add('drawn'), await add('spare')];
    await db.inkChunks.create({ pageId: 'page', startedAt: 1, files: [drawn.fileId!] });
    await deleteItems(db, [drawn.id, spare.id]);
    await emptyDeleted(db, files);
    expect(await db.files.get(drawn.fileId!)).toBeDefined();
    expect(await db.files.get(spare.fileId!)).toBeUndefined();
  });

  it('moves items with the notes pinned to them, and undoes all of it', async () => {
    const doc = await add('one');
    const note = await db.notes.create({ body: 'x', paperId: a, itemId: doc.id });
    const noteItem = await db.write((tx) => addItem(tx, { paperId: a, type: 'note', kind: 'note', title: 'x', noteId: note.id }));
    const undo = await moveItems(db, [doc.id], { paperId: b, week: 5, kind: 'lab' });
    expect(await db.items.get(doc.id)).toMatchObject({ paperId: b, week: 5, kind: 'lab' });
    expect(await db.items.get(noteItem.id)).toMatchObject({ paperId: b, kind: 'note' });
    expect((await db.notes.get(note.id))!.paperId).toBe(b);
    await undo();
    expect(await db.items.get(doc.id)).toMatchObject({ paperId: a, week: 2, kind: 'other' });
    expect((await db.notes.get(note.id))!.paperId).toBe(a);
  });

  it('renames a note and its item together', async () => {
    const note = await db.notes.create({ body: '', paperId: a });
    const item = await db.write((tx) => addItem(tx, { paperId: a, type: 'note', kind: 'note', title: 'Old', noteId: note.id }));
    const undo = await renameItem(db, item, 'New');
    expect((await db.notes.get(note.id))!.title).toBe('New');
    await undo();
    expect((await db.items.get(item.id))!.title).toBe('Old');
  });

  it('keeps a file while another item still uses it', async () => {
    const one = await add('same');
    const two = await add('same', b);
    await deleteItems(db, [one.id]);
    expect(await db.files.get(one.fileId!)).toBeDefined();
    const undo = await deleteItems(db, [two.id]);
    expect(await db.files.get(one.fileId!)).toBeUndefined();
    await undo();
    expect(await files.read((await db.files.get(one.fileId!))!)).toBeDefined();
  });

  it('lists what was deleted, restores it, and empties it for good', async () => {
    const [one, two] = [await add('one'), await add('two')];
    await deleteItems(db, [one.id, two.id]);
    expect((await listDeleted(db)).items.map((d) => d.item.title).sort()).toEqual(['one', 'two']);
    await restoreItems(db, [one.id]);
    expect(await db.items.get(one.id)).toBeDefined();
    expect(await emptyDeleted(db, files)).toBe(3);
    expect((await listDeleted(db)).items).toEqual([]);
    expect(await files.has(two.fileId!)).toBe(false);
    expect(await files.has(one.fileId!)).toBe(true);
    await restoreItems(db, [two.id]);
    expect(await db.items.get(two.id)).toBeUndefined();
  });

  it('brings back a paper with what went with it, but not what was deleted before', async () => {
    let at = Date.now();
    const slow = await openDatabase({ name: `t-${newId()}`, now: () => at });
    const paper = await slow.papers.create({ name: 'P' });
    const make = (title: string) => slow.write((tx) => addItem(tx, { paperId: paper.id, type: 'link', title }));
    const [before, during] = [await make('before'), await make('during')];
    await deleteItems(slow, [before.id]);
    at += 60_000;
    await slow.write(async (tx) => {
      await tx.items.remove(during.id);
      await tx.papers.remove(paper.id);
    });
    await restorePaper(slow, paper.id);
    expect((await slow.items.list({ where: { paperId: paper.id } })).map((i) => i.title)).toEqual(['during']);
  });
});

it('names an item of a kind that only a newer version knows', () => {
  const item = { type: 'file', kind: 'hologram' as never, week: 3 } as const;
  expect(placeLabel(item)).toBe('Week 3 file');
});

describe('what a recording or a note is from', () => {
  it('says so, and offers only what fits', () => {
    expect(placeLabel({ type: 'recording', kind: 'tutorial', week: 3 })).toBe('Week 3 tutorial recording');
    expect(placeLabel({ type: 'recording', kind: 'other', week: null })).toBe('Recording');
    expect(placeLabel({ type: 'note', kind: 'lab', week: 2 })).toBe('Week 2 lab notes');
    expect(placeLabel({ type: 'note', kind: 'note', week: null })).toBe('Note');
    expect(kindOptions([{ type: 'recording' }]).map((k) => k.label)).toEqual(['Lecture recording', 'Tutorial recording', 'Lab recording', 'Workshop recording', 'Recording']);
    expect(kindOptions([{ type: 'recording' }, { type: 'note' }]).map((k) => k.value)).toEqual(['lecture', 'tutorial', 'lab', 'workshop']);
    expect(kindOptions([{ type: 'file' }, { type: 'link' }])).toEqual([]);
  });
  it('can be changed, but a note never becomes slides', async () => {
    const db = await openDatabase({ name: `t-${newId()}` });
    const paper = await db.papers.create({ name: 'Kinds' });
    const note = await db.write((tx) => addItem(tx, { paperId: paper.id, type: 'note', kind: 'note', title: 'n' }));
    const undo = await moveItems(db, [note.id], { kind: 'tutorial' });
    expect((await db.items.get(note.id))!.kind).toBe('tutorial');
    await moveItems(db, [note.id], { kind: 'slides' });
    expect((await db.items.get(note.id))!.kind).toBe('tutorial');
    await undo();
    expect((await db.items.get(note.id))!.kind).toBe('note');
  });
});
