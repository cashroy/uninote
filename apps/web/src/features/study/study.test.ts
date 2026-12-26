import 'fake-indexeddb/auto';
import { addPaper, type Database, deviceZone, newId, openDatabase, type QuizQuestion } from '@uninote/core';
import { answerCard, covered, handIn, saveAnswer, startAttempt } from '@uninote/core/study';
import { beforeEach, describe, expect, it } from 'vitest';
import { addItem } from '../papers/items';
import { coverable, prepTopics, setDone } from './prep';
import { readQuickCards } from './readCards';
import { openSession, type Scope } from './session';
import { dueIn, nextUp, readStudy } from './useStudy';

describe('quick entry', () => {
  it('reads one card a line, columns from a spreadsheet, and Q and A blocks', () => {
    const { cards, left } = readQuickCards('mitosis :: two identical cells\r\nslope of $x^2$\t$2x$\n\nQ: What is a heap?\nA: A tree where\nparents come first\n\n3) Question: Why?\nAnswer: Because');
    expect(cards).toEqual([
      { front: 'mitosis', back: 'two identical cells' }, { front: 'slope of $x^2$', back: '$2x$' },
      { front: 'What is a heap?', back: 'A tree where\nparents come first' }, { front: 'Why?', back: 'Because' },
    ]);
    expect(left).toEqual([]);
  });
  it('says what is not a card yet, and leaves code alone', () => {
    const { cards, left } = readQuickCards('std::vector\nhalf ::\n:: other half\nQ: no answer');
    expect(cards).toEqual([]);
    expect(left).toEqual(['std::vector', 'half ::', ':: other half', 'no answer']);
    expect(readQuickCards('std::vector :: a list that grows').cards).toEqual([{ front: 'std::vector', back: 'a list that grows' }]);
    expect(readQuickCards('').cards).toEqual([]);
  });
});

describe('what to do next', () => {
  let db: Database;
  let paperId = '';
  let ids: { slides: string; loose: string; deckId: string; looseDeck: string };
  const question = (id: string, source: QuizQuestion['source'] = null): QuizQuestion => ({ id, type: 'choice', prompt: id, options: ['a', 'b'], answer: 'a', explanation: '', topic: '', source });
  const study = () => readStudy(db, [paperId], 20, Date.now(), deviceZone());
  const next = async () => nextUp(await study());
  beforeEach(async () => {
    db = await openDatabase({ name: `t-${newId()}` });
    await db.write(async (tx) => {
      paperId = (await addPaper(tx, { name: 'A' })).id;
      const slides = await addItem(tx, { paperId, type: 'file', kind: 'slides', title: 'Heaps', week: 2 });
      await addItem(tx, { paperId, type: 'file', kind: 'past-paper', title: 'Test 2025', week: null });
      const deck = await tx.decks.create({ paperId, title: 'Heap cards', sources: [{ itemId: slides.id, page: null }] });
      const looseDeck = await tx.decks.create({ paperId, title: 'Words' });
      await addItem(tx, { paperId, type: 'deck', title: 'Heap cards', week: 2, deckId: deck.id });
      const loose = await addItem(tx, { paperId, type: 'deck', title: 'Words', week: null, deckId: looseDeck.id });
      ids = { slides: slides.id, loose: loose.id, deckId: deck.id, looseDeck: looseDeck.id };
    });
  });

  it('goes cards, then what was begun, then what was missed, then what is new', async () => {
    expect((await next()).kind).toBe('empty');
    const card = await db.cards.create({ deckId: ids.deckId, front: 'f', back: 'b' });
    const quiz = await db.quizzes.create({ paperId, title: 'Q', questions: [question('q1'), question('q2')] });
    expect(await next()).toEqual({ kind: 'cards', due: 0, fresh: 1 });
    await answerCard(db, card.id, 4, Date.now(), deviceZone());
    expect(await next()).toMatchObject({ kind: 'quiz', quiz: { id: quiz.id } });
    const attempt = await startAttempt(db, { quizId: quiz.id, paperId, questionIds: ['q1', 'q2'] }, Date.now());
    await saveAnswer(db, attempt.id, 'q1', { response: 'b', correct: false });
    expect(await next()).toMatchObject({ kind: 'attempt', attempt: { id: attempt.id } });
    await handIn(db, attempt.id, new Map(quiz.questions.map((q) => [q.id, q])), Date.now());
    expect(await next()).toEqual({ kind: 'missed', paperId, questionIds: ['q1'] });
    const again = await startAttempt(db, { paperId, questionIds: ['q1'] }, Date.now() + 1000);
    await saveAnswer(db, again.id, 'q1', { response: 'a', correct: true });
    await db.attempts.update(again.id, { finishedAt: Date.now() + 2000 });
    expect(await next()).toMatchObject({ kind: 'done', next: expect.any(Number) as number });
  });

  it('puts a clock that is running before everything', async () => {
    await db.cards.create({ deckId: ids.deckId, front: 'f', back: 'b' });
    await startAttempt(db, { paperId, minutes: 10, questionIds: ['q1'] }, Date.now());
    expect((await next()).kind).toBe('attempt');
  });

  it('keeps new cards over the limit for later, and lets them in when asked', async () => {
    for (let i = 0; i < 5; i++) await db.cards.create({ deckId: ids.deckId, position: i, front: `f${i}`, back: 'b' });
    const { cards } = await study();
    expect(dueIn(cards, 2)).toEqual({ due: 0, fresh: 2, unseen: 5 });
    const scope: Scope = { deck: ids.deckId, paper: null, test: null, topic: null, all: false };
    expect(await openSession(db, scope, 2, 0)).toMatchObject({ total: 5, heldBack: 3, queue: { cards: [{ front: 'f0' }, { front: 'f1' }] } });
    expect((await openSession(db, scope, 2, 10))?.queue.cards).toHaveLength(5);
    expect(await openSession(db, { ...scope, deck: 'gone' }, 2, 0)).toBeUndefined();
  });

  it('finds what a test covers: by document, and by deck when there is none', async () => {
    await db.cards.create({ deckId: ids.deckId, front: 'f', back: 'b' });
    await db.cards.create({ deckId: ids.looseDeck, front: 'w', back: 'b' });
    await db.quizzes.create({ paperId, title: 'Q', questions: [question('q1', { itemId: ids.slides, page: 3 }), question('q2')] });
    const s = await study();
    expect(covered(s, [ids.slides, 'gone', ids.loose], Date.now(), deviceZone())).toMatchObject([
      { id: ids.slides, title: 'Heaps', cards: 1, questions: 1, total: 2, tried: 0, level: 'untried', questionIds: ['q1'] },
      { id: ids.loose, title: 'Words', cards: 1, questions: 0, level: 'untried' },
    ]);
    // Past papers are not a topic, and neither is a deck about a document that can be chosen itself.
    expect(coverable(s.items, (i) => i.deckId === ids.deckId).map((i) => i.title)).toEqual(['Heaps', 'Words']);
    const test = await db.tasks.create({ paperId, kind: 'test', title: 'Test', coverage: [ids.slides, ids.loose] });
    const scope: Scope = { deck: null, paper: null, test: test.id, topic: null, all: true };
    expect((await openSession(db, scope, 20, 0))?.queue.cards.map((c) => c.front).sort()).toEqual(['f', 'w']);
    expect(await openSession(db, { ...scope, topic: ids.loose }, 20, 0)).toMatchObject({ title: 'Words', queue: { cards: [{ front: 'w' }] } });
  });

  it('ticks a topic off and takes it back, without touching the others', async () => {
    const test = await db.tasks.create({ paperId, kind: 'test', title: 'Test', coverage: [ids.slides, ids.loose] });
    await setDone(db, test.id, ids.slides, '2027-03-01');
    await setDone(db, test.id, ids.loose, '2027-03-02');
    await setDone(db, test.id, ids.slides, null);
    const saved = (await db.tasks.get(test.id))!;
    expect(saved.prep).toEqual({ [ids.loose]: '2027-03-02' });
    expect(prepTopics(saved, covered(await study(), saved.coverage, Date.now(), deviceZone())).map((t) => t.doneOn)).toEqual([null, '2027-03-02']);
  });
});
