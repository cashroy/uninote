import { answersOf, replay, type Rating, scheduleOf, settleCards, answerCard, saveAnswer, startAttempt } from '@uninote/core/study';
import { describe, expect, it } from 'vitest';
import { device, world } from './helpers';

const NZ = 'Pacific/Auckland';

describe('studying on two devices, through Drive', () => {
  it('ends with the same card on both, made from every answer', async () => {
    const w = world();
    const [laptop, phone] = [await device(w, { name: 'laptop' }), await device(w, { name: 'phone', skew: 4000 })];
    const deck = await laptop.db.decks.create({ paperId: 'p', title: 'Terms' });
    const cards = [];
    for (let i = 0; i < 6; i++) cards.push((await laptop.db.cards.create({ deckId: deck.id, front: `Q${i}`, back: 'A', position: i })).id);
    const { id: attempt } = await startAttempt(laptop.db, { paperId: 'p', questionIds: ['a', 'b'] }, w.now());
    await laptop.sync();
    await phone.sync();

    laptop.online = phone.online = false;
    for (const [i, id] of cards.entries()) {
      w.forward(5000);
      await answerCard(laptop.db, id, ((i % 4) + 1) as Rating, w.now(), NZ);
      w.forward(5000);
      if (i % 2) await answerCard(phone.db, id, 3, w.now(), NZ);
    }
    // Each answers a different question, and both count.
    await saveAnswer(phone.db, attempt, 'a', { response: 'x', correct: true });
    await saveAnswer(laptop.db, attempt, 'b', { response: 'y', correct: false });
    laptop.online = phone.online = true;
    for (let i = 0; i < 2; i++) for (const d of [laptop, phone]) {
      await d.sync();
      await settleCards(d.db, w.now(), NZ);
      w.forward(60_000);
    }
    await laptop.sync();
    await phone.sync();

    for (const id of cards) {
      const [here, there] = [(await laptop.db.cards.get(id))!, (await phone.db.cards.get(id))!];
      expect(scheduleOf(here)).toEqual(scheduleOf(there));
      expect(scheduleOf(here)).toEqual(replay(await phone.db.reviews.list({ where: { cardId: id } }), NZ));
    }
    expect(await laptop.db.reviews.list()).toHaveLength(9);
    for (const { db } of [laptop, phone]) {
      expect(answersOf((await db.attempts.get(attempt))!)).toEqual([{ questionId: 'a', response: 'x', correct: true }, { questionId: 'b', response: 'y', correct: false }]);
    }
    laptop.db.close();
    phone.db.close();
  });
});
