import 'fake-indexeddb/auto';
import { addPaper, type Database, type Item, newId, openDatabase } from '@uninote/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { deleteItems, moveItems, renameItem, restoreItems } from '../papers/items';
import { lastThatFits, passagesOf, saveMade, type Source, withExample, inputOf } from './make';

const source = (pages: string[]): Source => ({ item: { id: 'slides', title: 'Week 3 slides', week: 3 } as Item, text: { state: 'done', unit: 'slide', pages } });

describe('choosing pages', () => {
  it('keeps page numbers when some have no words', () => {
    expect(passagesOf([source(['one', '', 'three'])]).map((p) => p.page)).toEqual([1, 3]);
    expect(passagesOf([source(['one', 'two', 'three'])], { from: 2, to: 3 }).map((p) => p.text)).toEqual(['two', 'three']);
  });
  it('stops at the last page that fits', () => {
    const long = source(Array.from({ length: 10 }, () => 'a'.repeat(1000)));
    expect(lastThatFits(long, 1, 3300)).toBe(3);
    expect(lastThatFits(long, 9, 1e6)).toBe(10);
  });
});

describe('following a past paper', () => {
  it('adds only what fits, after the material, and says that it is an example', () => {
    const input = inputOf(passagesOf([source(['one', 'two'])]), 'trees', 5);
    const past = { ...source(Array.from({ length: 10 }, () => 'a'.repeat(1000))), item: { id: 'past', title: 'Test 2025' } as Item };
    const sent = withExample(input, past, 3300);
    expect(sent.passages?.map((p) => p.itemId)).toEqual(['slides', 'slides', 'past', 'past', 'past']);
    expect(sent.request).toMatch(/^S3 and after are a past paper\..*\ntrees$/);
    expect(sent.count).toBe(5);
    expect(withExample(input, { ...past, text: { state: 'done', unit: 'page', pages: ['é'.repeat(9000)] } }, 1000).passages?.[2]?.text.length).toBeLessThanOrEqual(500);
    expect(withExample(input, { ...past, text: { state: 'empty', unit: 'page', pages: [''] } }, 1000)).toBe(input);
  });
});

describe('saving', () => {
  let db: Database;
  let [a, b] = ['', ''];
  const sources = [source(['one', 'two'])];
  const place = () => ({ paperId: a, week: 3, title: 'Mine', engine: 'builtin', sources });
  const passages = passagesOf(sources);
  beforeEach(async () => {
    db = await openDatabase({ name: `t-${newId()}` });
    [a, b] = await db.write(async (tx) => [(await addPaper(tx, { name: 'A' })).id, (await addPaper(tx, { name: 'B' })).id] as [string, string]);
  });

  it('keeps text as an ordinary note, with where it came from', async () => {
    const id = await saveMade(db, { kind: 'summary', body: 'Water moves.', used: [1], passages }, place());
    const item = (await db.items.get(id))!;
    const note = (await db.notes.get(item.noteId!))!;
    expect(item).toMatchObject({ type: 'note', paperId: a, week: 3, title: 'Mine' });
    expect(note.body).toContain('Made with AI');
    expect(note.body).toContain('1. [Week 3 slides, slide 2](uninote:items/slides?page=2)');
    expect(await db.summaries.list()).toMatchObject([{ kind: 'summary', engine: 'builtin', noteId: note.id, sources: [{ itemId: 'slides', page: 2 }] }]);
  });

  it('keeps cards in a deck that moves, is renamed, deleted and brought back as one', async () => {
    const id = await saveMade(db, { kind: 'cards', passages, cards: [{ front: 'q1', back: 'a1', source: 1 }, { front: 'q2', back: 'a2', source: null }] }, place());
    const { deckId } = (await db.items.get(id))!;
    const cards = async () => (await db.cards.list({ where: { deckId: deckId! } })).sort((x, y) => x.position - y.position);
    expect(await cards()).toMatchObject([{ front: 'q1', state: 'new', dueAt: null, source: { itemId: 'slides', page: 2 } }, { front: 'q2', source: null }]);
    await db.cards.remove((await cards())[1]!.id);
    await moveItems(db, [id], { paperId: b });
    await renameItem(db, (await db.items.get(id))!, 'New name');
    expect(await db.decks.get(deckId!)).toMatchObject({ paperId: b, title: 'New name' });
    await deleteItems(db, [id]);
    expect(await cards()).toEqual([]);
    expect(await db.decks.get(deckId!)).toBeUndefined();
    await restoreItems(db, [id]);
    expect(await db.decks.get(deckId!)).toBeDefined();
    expect((await cards()).length).toBeGreaterThan(0);
  });

  it('keeps practice questions', async () => {
    const id = await saveMade(db, { kind: 'quiz', passages, questions: [{ type: 'choice', prompt: 'p', options: ['x', 'y'], answer: 'y', explanation: 'e', topic: 't', source: 0 }] }, place());
    const { quizId } = (await db.items.get(id))!;
    expect((await db.quizzes.get(quizId!))!.questions).toMatchObject([{ prompt: 'p', answer: 'y', source: { itemId: 'slides', page: 1 } }]);
    await deleteItems(db, [id]);
    expect(await db.quizzes.get(quizId!)).toBeUndefined();
  });
});
