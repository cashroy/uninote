import type { Database, Reader } from '../db';
import { sameValue } from '../merge';
import type { Card, Millis, Review } from '../schema';
import { type Rating, replay, type Schedule, schedule, scheduleOf, startOfToday } from './schedule';

/**
 * Answers to cards, as kept in the database.
 *
 * Each answer is a row in `reviews` that is never changed, and the card holds what they add up to. When two
 * devices answer the same card offline, both rows arrive but only one version of the card can win. The card
 * says how many answers it was made from, so that shows, and it is worked out again from all of them. Every
 * device gets the same result from the same rows.
 */

export interface Answer {
  reviewId: string;
  cardId: string;
  before: Schedule;
  after: Schedule;
}

/** The card as its answers say it should be. */
function settled(card: Card, reviews: readonly Review[], zone: string): Schedule {
  const given = reviews.filter((r) => !r.deletedAt);
  // Fewer rows than it was made from: sync has not brought them all yet, so leave it alone.
  if (given.length === card.reps || reviews.length < card.reps) return scheduleOf(card);
  return replay(given, zone);
}
const answersTo = (tx: Reader, cardId: string) => tx.reviews.list({ where: { cardId }, deleted: 'include' });

/** Saves one answer. Undefined when the card is gone. */
export function answerCard(db: Database, cardId: string, rating: Rating, now: Millis, zone: string): Promise<Answer | undefined> {
  return db.write(async (tx) => {
    const card = await tx.cards.get(cardId);
    if (!card) return undefined;
    const before = settled(card, await answersTo(tx, cardId), zone);
    const after = schedule(before, rating, now, zone);
    const review = await tx.reviews.create({ cardId, deckId: card.deckId, rating, reviewedAt: after.lastReviewedAt!, isNew: before.state === 'new' });
    await tx.cards.update(cardId, after);
    return { reviewId: review.id, cardId, before, after };
  });
}

/** Takes an answer back, as if it was never given. Later answers, from here or elsewhere, still count. */
export function undoAnswer(db: Database, answer: Answer, zone: string): Promise<void> {
  return db.write(async (tx) => {
    if (await tx.reviews.get(answer.reviewId)) await tx.reviews.remove(answer.reviewId);
    const card = await tx.cards.get(answer.cardId);
    if (!card) return;
    const untouched = sameValue(scheduleOf(card), answer.after);
    await tx.cards.update(card.id, untouched ? answer.before : settled(card, await answersTo(tx, card.id), zone));
  });
}

const LOOK_BACK = 90 * 86_400_000;

/**
 * Puts right the cards that were answered on several devices at once. Cheap when nothing came from elsewhere,
 * so call it whenever studying starts. Give `cardIds` to look at those whatever their age. Returns how many changed.
 */
export async function settleCards(db: Database, now: Millis, zone: string, cardIds: readonly string[] = []): Promise<number> {
  const recent = await db.reviews.list({ range: { field: 'reviewedAt', from: now - LOOK_BACK }, deleted: 'include' });
  const wanted = [...new Set([...cardIds, ...recent.filter((r) => r.deviceId !== db.deviceId).map((r) => r.cardId)])];
  let changed = 0;
  for (let i = 0; i < wanted.length; i += 100) {
    await db.write(async (tx) => {
      for (const id of wanted.slice(i, i + 100)) {
        const card = await tx.cards.get(id);
        if (!card) continue;
        const right = settled(card, await answersTo(tx, id), zone);
        if (sameValue(right, scheduleOf(card))) continue;
        await tx.cards.update(id, right);
        changed++;
      }
    });
  }
  return changed;
}

/** How many new cards may still be started today. A card started on two devices counts once. */
export async function newCardsLeft(db: Reader, perDay: number, now: Millis, zone: string): Promise<number> {
  const today = await db.reviews.list({ range: { field: 'reviewedAt', from: startOfToday(now, zone) } });
  return Math.max(0, perDay - new Set(today.filter((r) => r.isNew).map((r) => r.cardId)).size);
}
