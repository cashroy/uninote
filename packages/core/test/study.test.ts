import { describe, expect, it } from 'vitest';
import { type Attempt, type Card, type Database, type Deck, instantOf, type Item, newId, type Quiz, type QuizQuestion, zonedParts } from '../src/index';
import {
  answerCard, answered, dueQueue, endsAt, handIn, isDue, lastMarks, leftIn, levelOf, mastery, missedQuestions, newCardsLeft, nextCard, optionsFor,
  planPrep, type PrepTopic, type Rating, recall, replay, answersOf, markLate, saveAnswer, schedule, type Schedule, scheduleOf, scoreOf, settleCards, startAttempt, undoAnswer, UNSEEN, wholeQueue,
} from '../src/study/index';
import { device, send } from './helpers';

const NZ = 'Pacific/Auckland';
const at = (date: string, time = '10:00', zone = NZ) => instantOf(date, time, zone);
const dayOf = (s: Schedule, zone = NZ) => zonedParts(s.dueAt!, zone).date;
/** Answers in a row, each on the day the one before asked for. */
const run = (ratings: Rating[], start = at('2027-03-01')) => {
  let card = UNSEEN;
  let now = start;
  for (const r of ratings) {
    card = schedule(card, r, now, NZ);
    now = card.dueAt!;
  }
  return card;
};

describe('scheduling', () => {
  it('shows a new card again the same day, then waits longer each time', () => {
    const now = at('2027-03-01');
    const first = schedule(UNSEEN, 3, now, NZ);
    expect(first).toMatchObject({ state: 'learning', dueAt: now + 600_000, reps: 1, lapses: 0, lastRating: 3, lastReviewedAt: now });
    const second = schedule(first, 3, first.dueAt!, NZ);
    expect(second.state).toBe('review');
    expect(dayOf(second)).toBe('2027-03-03');
    const waits = [3, 4, 5, 6].map((n) => run(Array(n).fill(3) as Rating[])).map((c) => (c.dueAt! - c.lastReviewedAt!) / 86_400_000);
    expect(waits).toEqual([...waits].sort((a, b) => a - b));
    expect(waits.at(-1)).toBeGreaterThan(60);
  });

  it('gives an easier answer a longer wait, and never more than a year', () => {
    const card = run([3, 3, 3]);
    const later = [2, 3, 4].map((r) => schedule(card, r as Rating, card.dueAt!, NZ).dueAt!);
    expect(new Set(later).size).toBe(3);
    expect(later).toEqual([...later].sort((a, b) => a - b));
    const known = run([4, 4, 4, 4, 4, 4]);
    expect(known.dueAt! - known.lastReviewedAt!).toBeLessThan(366 * 86_400_000);
  });

  it('brings a forgotten card back in minutes, and counts the lapse once', () => {
    const card = run([3, 3, 3]);
    const lost = schedule(card, 1, card.dueAt!, NZ);
    expect(lost).toMatchObject({ state: 'relearning', lapses: 1, dueAt: card.dueAt! + 600_000 });
    expect(lost.stability).toBeLessThan(card.stability);
    expect(schedule(lost, 1, lost.dueAt!, NZ).lapses).toBe(1);
    expect(schedule(lost, 3, lost.dueAt!, NZ).state).toBe('review');
  });

  it('is due on a day of the student’s clock, from its first minute', () => {
    const card = schedule(run([3]), 3, at('2027-03-01', '23:50'), NZ);
    expect(dayOf(card)).toBe('2027-03-03');
    expect(isDue(card, at('2027-03-02', '23:59'), NZ)).toBe(false);
    expect(isDue(card, at('2027-03-03', '00:00'), NZ)).toBe(true);
    // A few hours' flight does not move it to another day.
    expect(isDue(card, at('2027-03-03', '08:00', 'Australia/Perth'), 'Australia/Perth')).toBe(true);
    expect(isDue(card, at('2027-03-02', '20:00', 'Australia/Perth'), 'Australia/Perth')).toBe(false);
  });

  it('counts days, not hours, when the clocks change', () => {
    // In Auckland 4 April 2027 has 25 hours and 26 September has 23.
    for (const [before, next, after] of [['2027-04-03', '2027-04-04', '2027-04-05'], ['2027-09-25', '2027-09-26', '2027-09-27']] as const) {
      const steady: Schedule = { ...run([3, 3]), stability: 2, dueAt: at(before), lastReviewedAt: at('2027-04-01') };
      const card = schedule({ ...steady, lastReviewedAt: at(before, '09:00') }, 2, at(before, '23:30'), NZ);
      expect(dayOf(card)).toBe(card.dueAt! < at(after, '00:00') ? next : after);
      expect(zonedParts(card.dueAt!, NZ).time).toBe('12:00');
      // Late one evening to early next morning is a day; nearly 25 hours within a day is not.
      const seen = (from: number, to: number) => recall({ ...steady, lastReviewedAt: from }, to, NZ);
      expect(seen(at(before, '23:50'), at(next, '00:10'))).toBe(seen(at('2027-06-01'), at('2027-06-02')));
      expect(seen(at(next, '00:05'), at(next, '23:55'))).toBe(1);
    }
  });

  it('copes with a clock that was moved back', () => {
    const card = run([3, 3]);
    const next = schedule(card, 3, card.lastReviewedAt! - 86_400_000 * 40, NZ);
    expect(next.lastReviewedAt).toBe(card.lastReviewedAt);
    expect(next.dueAt).toBeGreaterThan(card.lastReviewedAt!);
  });

  it('gives the same card from the same answers in any order', () => {
    const answers = ([3, 3, 1, 3, 4] as Rating[]).map((rating, i) => ({ id: `r${i}`, rating, reviewedAt: at(`2027-03-${10 + i}`) }));
    expect(replay([...answers].reverse(), NZ)).toEqual(replay(answers, NZ));
    expect(replay(answers, NZ).reps).toBe(5);
    expect(replay([], NZ)).toEqual(UNSEEN);
  });
});

const card = (over: Partial<Card> = {}): Card => ({ id: newId(), deckId: 'd', front: 'f', back: 'b', source: null, position: 0, createdAt: 0, updatedAt: '', deviceId: '', deletedAt: null, ...UNSEEN, ...over });

describe('a session', () => {
  const now = at('2027-03-10');
  it('takes the longest waiting first, with a few new cards in between', () => {
    const due = [1, 2, 3, 4].map((n) => card({ id: `due${n}`, ...run([3, 3]), dueAt: at(`2027-03-0${n}`) }));
    const later = card({ ...run([3, 3]), dueAt: at('2027-03-11') });
    const fresh = [1, 2, 3].map((n) => card({ id: `new${n}` }));
    const queue = dueQueue([...fresh, later, ...due.toReversed()], 2, now, NZ);
    expect(queue.cards.map((c) => c.id)).toEqual(['due1', 'due2', 'new1', 'due3', 'new2', 'due4']);
    expect(dueQueue([...fresh, later], 0, now, NZ)).toEqual({ cards: [], soon: [] });
    expect(leftIn(queue)).toBe(6);
  });

  it('brings a forgotten card back when its wait is over, or when nothing else is left', () => {
    const [a, b] = [card({ id: 'a' }), card({ id: 'b' })];
    let queue = dueQueue([a, b], 5, now, NZ);
    expect(nextCard(queue, now)!.id).toBe('a');
    queue = answered(queue, { ...a, ...schedule(a, 1, now, NZ) });
    expect(nextCard(queue, now + 1000)!.id).toBe('b');
    expect(nextCard(queue, now + 61_000)!.id).toBe('a');
    queue = answered(queue, { ...b, ...schedule(b, 4, now, NZ) });
    expect(nextCard(queue, now + 2000)!.id).toBe('a');
    queue = answered(queue, { ...a, ...schedule(a, 4, now, NZ) });
    expect(nextCard(queue, now)).toBeUndefined();
  });

  it('can go over everything, the least known first', () => {
    const strong = card({ id: 'strong', ...run([4, 4, 4]), lastReviewedAt: now });
    const old = card({ id: 'old', ...run([3, 3]), lastReviewedAt: at('2027-01-01') });
    expect(wholeQueue([strong, old, card({ id: 'new' })], now, NZ).cards.map((c) => c.id)).toEqual(['new', 'old', 'strong']);
  });
});

describe('answers in the database', () => {
  const now = at('2027-03-10');
  const make = async (db: Database, id = 'c1') => {
    await db.cards.create({ id, deckId: 'd', front: 'Q', back: 'A' });
    return id;
  };
  const get = async (db: Database) => scheduleOf((await db.cards.get('c1'))!);
  /** Two devices that share one card, both offline from here. `sync` brings them together. */
  const two = async () => {
    const [a, b] = [await device({ now: () => now }), await device({ now: () => now + 1000 })];
    await make(a);
    let [seqA, seqB] = [0, 0];
    const sync = async () => {
      seqA = (await send(a, b, seqA)).seq;
      seqB = (await send(b, a, seqB)).seq;
    };
    await sync();
    return { a, b, sync };
  };

  it('writes one row and all of the card for an answer', async () => {
    const db = await device();
    await make(db);
    const answer = (await answerCard(db, 'c1', 3, now, NZ))!;
    expect(await get(db)).toEqual(answer.after);
    expect(await db.reviews.list()).toMatchObject([{ cardId: 'c1', deckId: 'd', rating: 3, reviewedAt: now, isNew: true }]);
    expect((await db.log.since(0)).filter((c) => c.table === 'cards')).toHaveLength(2);
    expect(await answerCard(db, 'gone', 3, now, NZ)).toBeUndefined();
    db.close();
  });

  it('undoes answers one after another, exactly', async () => {
    const db = await device();
    await make(db);
    const one = (await answerCard(db, 'c1', 3, now, NZ))!;
    const two = (await answerCard(db, 'c1', 1, now + 60_000, NZ))!;
    await undoAnswer(db, two, NZ);
    expect(await get(db)).toEqual(one.after);
    await undoAnswer(db, one, NZ);
    await undoAnswer(db, one, NZ);
    expect(await get(db)).toEqual(UNSEEN);
    expect(await db.reviews.list()).toEqual([]);
    expect(await newCardsLeft(db, 20, now, NZ)).toBe(20);
    db.close();
  });

  it('keeps both answers when two devices answered the same card offline', async () => {
    const { a, b, sync } = await two();
    await answerCard(a, 'c1', 1, now, NZ);
    await answerCard(b, 'c1', 3, now + 5000, NZ);
    await sync();
    expect((await get(a)).reps).toBe(1);
    expect([await settleCards(a, now, NZ), await settleCards(b, now, NZ)]).toEqual([1, 1]);
    const wanted = replay([{ id: '1', rating: 1, reviewedAt: now }, { id: '2', rating: 3, reviewedAt: now + 5000 }], NZ);
    expect([await get(a), await get(b)]).toEqual([wanted, wanted]);
    await sync();
    expect([await settleCards(a, now, NZ), await settleCards(b, now, NZ)]).toEqual([0, 0]);
    expect([await get(a), await get(b)]).toEqual([wanted, wanted]);
    // One new card, though both started it.
    expect(await newCardsLeft(a, 20, now, NZ)).toBe(19);
    a.close();
    b.close();
  });

  it('builds the next answer on all of them, even before anything was put right', async () => {
    const { a, b, sync } = await two();
    await answerCard(a, 'c1', 1, now, NZ);
    await answerCard(b, 'c1', 3, now + 5000, NZ);
    await sync();
    expect((await answerCard(a, 'c1', 3, now + 60_000, NZ))!.after.reps).toBe(3);
    a.close();
    b.close();
  });

  it('undoes on one device while the other goes on', async () => {
    const { a, b, sync } = await two();
    const first = (await answerCard(a, 'c1', 1, now, NZ))!;
    await sync();
    await answerCard(b, 'c1', 3, now + 60_000, NZ);
    await undoAnswer(a, first, NZ);
    await sync();
    await settleCards(a, now, NZ);
    await settleCards(b, now, NZ);
    const wanted = replay([{ id: '2', rating: 3, reviewedAt: now + 60_000 }], NZ);
    expect([await get(a), await get(b)]).toEqual([wanted, wanted]);
    a.close();
    b.close();
  });

  it('leaves a card alone while some of its answers have not arrived', async () => {
    const { a, b } = await two();
    await answerCard(a, 'c1', 3, now, NZ);
    await answerCard(a, 'c1', 3, now + 600_000, NZ);
    const changes = await a.log.since(0);
    await b.applyChanges(changes.filter((c) => c.table === 'cards'));
    expect(await settleCards(b, now, NZ, ['c1'])).toBe(0);
    expect((await get(b)).reps).toBe(2);
    a.close();
    b.close();
  });

  it('limits new cards by the day where the student is', async () => {
    const db = await device();
    for (const id of ['x', 'y', 'z']) await make(db, id);
    const night = at('2027-03-10', '23:30');
    await answerCard(db, 'x', 3, night, NZ);
    await answerCard(db, 'y', 3, night, NZ);
    await answerCard(db, 'y', 3, night + 600_000, NZ);
    expect(await newCardsLeft(db, 3, night, NZ)).toBe(1);
    expect(await newCardsLeft(db, 1, night, NZ)).toBe(0);
    expect(await newCardsLeft(db, 3, at('2027-03-11', '00:01'), NZ)).toBe(3);
    db.close();
  });
});

const base = { createdAt: 0, updatedAt: '', deviceId: '', deletedAt: null };
const question = (id: string, over: Partial<QuizQuestion> = {}): QuizQuestion => ({ id, type: 'choice', prompt: id, options: ['yes', 'no'], answer: 'yes', explanation: '', topic: '', source: null, ...over });
const quiz = (questions: QuizQuestion[], over: Partial<Quiz> = {}): Quiz => ({ id: 'q', paperId: 'p', taskId: null, title: 'My quiz', questions, sources: [], ...base, ...over });
const attempt = (startedAt: number, marks: Record<string, boolean | null>): Attempt =>
  ({ id: `a${startedAt}`, quizId: 'q', paperId: 'p', taskId: null, minutes: null, startedAt, finishedAt: startedAt, answers: Object.entries(marks).map(([questionId, correct]) => ({ questionId, response: '', correct })), ...base });

describe('attempts', () => {
  it('can be left, changed elsewhere, and handed in', async () => {
    const db = await device();
    const questions = [question('a'), question('b'), question('c', { type: 'short', options: [], answer: 'words' }), question('d')];
    const all = new Map(questions.map((q) => [q.id, q]));
    const { id } = await startAttempt(db, { quizId: 'q', paperId: 'p', minutes: 10, questionIds: ['a', 'b', 'c', 'd'] }, 1000);
    await Promise.all([saveAnswer(db, id, 'a', { response: 'yes' }), saveAnswer(db, id, 'b', { response: 'no' }), saveAnswer(db, id, 'c', { response: 'my words' })]);
    expect(endsAt((await db.attempts.get(id))!)).toBe(601_000);
    // Hours later, it still ended when its time was up.
    const done = await handIn(db, id, all, 9_000_000);
    expect(done.finishedAt).toBe(601_000);
    expect(scoreOf(done)).toEqual({ asked: 4, right: 1, wrong: 1, unmarked: 1, blank: 1 });
    await saveAnswer(db, id, 'c', { correct: true });
    expect(scoreOf(await handIn(db, id, all, 9_500_000))).toMatchObject({ right: 2, unmarked: 0, blank: 1 });
    db.close();
  });

  it('marks a choice that comes from another device after it was handed in', async () => {
    const db = await device();
    const all = new Map([question('a'), question('b')].map((q) => [q.id, q]));
    const { id } = await startAttempt(db, { quizId: 'q', paperId: 'p', questionIds: ['a', 'b'] }, 1000);
    await saveAnswer(db, id, 'a', { response: 'yes', correct: true });
    expect(await markLate(db, (await db.attempts.get(id))!, all)).toBe(false);
    await handIn(db, id, all, 2000);
    await saveAnswer(db, id, 'b', { response: 'no' });
    expect(await markLate(db, (await db.attempts.get(id))!, all)).toBe(true);
    expect(answersOf((await db.attempts.get(id))!)[1]).toEqual({ questionId: 'b', response: 'no', correct: false });
    expect(await markLate(db, (await db.attempts.get(id))!, all)).toBe(false);
    db.close();
  });

  it('goes by the last mark, and leaves out what was not answered', () => {
    const attempts = [attempt(2, { a: true, b: null, c: false }), attempt(1, { a: false, b: false })];
    expect([...lastMarks(attempts)]).toEqual([['a', true], ['b', false], ['c', false]]);
    expect(missedQuestions([quiz([question('a'), question('b'), question('c'), question('d')])], attempts).map((q) => q.id)).toEqual(['b', 'c']);
  });

  it('mixes the options the same way every time, unless their order matters', () => {
    const q = question('a', { options: ['one', 'two', 'three', 'four'] });
    expect(optionsFor(q, 'x')).toEqual(optionsFor(q, 'x'));
    expect(optionsFor(q, 'x').toSorted()).toEqual(q.options.toSorted());
    const firsts = new Set(Array.from({ length: 40 }, (_, i) => optionsFor(q, `try${i}`)[0]));
    expect(firsts.size).toBe(4);
    const fixed = question('b', { options: ['one', 'two', 'All of the above'] });
    expect(optionsFor(fixed, 'x')).toEqual(fixed.options);
  });
});

describe('mastery', () => {
  const now = at('2027-03-10');
  const deck = (id: string, over: Partial<Deck> = {}): Deck => ({ id, paperId: 'p', title: id, sources: [], ...base, ...over });
  const items = [{ id: 'l1', title: 'Lecture 1' }, { id: 'l2', title: 'Lecture 2' }] as Item[];
  const known = { ...run([3, 3, 3]), lastReviewedAt: now };

  it('puts cards and questions under the document they came from', () => {
    const data = {
      items, decks: [deck('mine'), deck('two', { sources: [{ itemId: 'l2', page: null }] })],
      cards: [card({ deckId: 'mine', source: { itemId: 'l1', page: 3 }, ...known }), card({ deckId: 'mine', source: { itemId: 'gone', page: 1 } }), card({ deckId: 'two' }), card({ deckId: 'missing' })],
      quizzes: [quiz([question('a', { source: { itemId: 'l1', page: null } }), question('b', { topic: 'Loops' }), question('c')])],
      attempts: [attempt(1, { a: false, b: true })],
    };
    const topics = mastery(data, now, NZ);
    expect(topics.map((t) => [t.title, t.itemId, t.cards, t.questions, t.tried, t.known])).toEqual([
      ['Lecture 1', 'l1', 1, 1, 2, 1], ['mine', null, 1, 0, 0, 0], ['Lecture 2', 'l2', 1, 0, 0, 0], ['Loops', null, 0, 1, 1, 1], ['My quiz', null, 0, 1, 0, 0],
    ]);
    expect(topics.map((t) => t.level)).toEqual(['unsure', 'untried', 'untried', 'unsure', 'untried']);
  });

  it('says nothing from too few answers, and does not call a topic known from a corner of it', () => {
    expect(levelOf({ total: 30, tried: 0, known: 0 })).toBe('untried');
    expect(levelOf({ total: 30, tried: 4, known: 4 })).toBe('unsure');
    expect(levelOf({ total: 3, tried: 3, known: 3 })).toBe('strong');
    expect(levelOf({ total: 2, tried: 2, known: 2 })).toBe('unsure');
    expect(levelOf({ total: 30, tried: 6, known: 6 })).toBe('mixed');
    expect(levelOf({ total: 10, tried: 6, known: 3 })).toBe('weak');
    expect(levelOf({ total: 10, tried: 10, known: 9 })).toBe('strong');
  });

  it('stops counting a card that was last seen long ago', () => {
    const of = (c: Card) => mastery({ items, decks: [deck('mine')], cards: [c], quizzes: [], attempts: [] }, now, NZ)[0]!.known;
    expect(of(card({ deckId: 'mine', ...known }))).toBe(1);
    expect(of(card({ deckId: 'mine', ...known, stability: 2, lastReviewedAt: at('2026-10-01') }))).toBe(0);
    expect(of(card({ deckId: 'mine', ...schedule(known, 1, now, NZ) }))).toBe(0);
  });
});

describe('the plan up to a test', () => {
  const topics = (n: number, over: (i: number) => Partial<PrepTopic> = () => ({})): PrepTopic[] => Array.from({ length: n }, (_, i) => ({ id: `t${i + 1}`, level: 'untried', doneOn: null, ...over(i) }));
  const ids = (days: ReturnType<typeof planPrep>) => days.map((d) => d.topics.map((t) => t.id).join('+'));

  it('spreads topics over the days, and keeps the end for practice and loose ends', () => {
    const days = planPrep(topics(10), '2027-03-01', '2027-03-08');
    expect(ids(days)).toEqual(['t1+t2', 't3+t4', 't5+t6', 't7+t8', 't9+t10', '', '']);
    expect(days.map((d) => d.timed)).toEqual([false, false, false, false, false, true, false]);
    expect(days.at(-1)).toMatchObject({ date: '2027-03-07', last: true });
  });

  it('moves along when a day is missed, and does not add more once today is done', () => {
    const missed = planPrep(topics(6), '2027-03-02', '2027-03-06');
    expect(ids(missed)).toEqual(['t1+t2', 't3+t4', 't5+t6', '']);
    const after = planPrep(topics(6, (i) => (i < 2 ? { doneOn: '2027-03-02' } : {})), '2027-03-02', '2027-03-06');
    expect(ids(after)).toEqual(['t1+t2', 't3+t4', 't5+t6', '']);
    expect(after[0]!.topics.every((t) => t.done)).toBe(true);
  });

  it('comes back to what turned out weak', () => {
    const days = planPrep(topics(4, (i) => (i < 2 ? { doneOn: '2027-03-01', level: i ? 'weak' : 'strong' } : {})), '2027-03-02', '2027-03-06');
    expect(days.flatMap((d) => d.topics)).toEqual([{ id: 't3', done: false, again: false }, { id: 't4', done: false, again: false }, { id: 't2', done: false, again: true }]);
  });

  it('works on the last day, on the day itself, far ahead and with nothing to cover', () => {
    expect(ids(planPrep(topics(3), '2027-03-05', '2027-03-06'))).toEqual(['t1+t2+t3']);
    expect(planPrep(topics(3), '2027-03-06', '2027-03-06')).toEqual([]);
    expect(planPrep(topics(3), '2027-03-07', '2027-03-06')).toEqual([]);
    const far = planPrep(topics(3), '2027-03-01', '2027-06-01');
    expect([far[0]!.date, far.length]).toEqual(['2027-05-11', 21]);
    expect(planPrep([], '2027-03-01', '2027-03-04').every((d) => !d.topics.length)).toBe(true);
    // Across the end of daylight saving there is still one entry for each day.
    expect(planPrep(topics(2), '2027-04-02', '2027-04-06').map((d) => d.date)).toEqual(['2027-04-02', '2027-04-03', '2027-04-04', '2027-04-05']);
  });
});
