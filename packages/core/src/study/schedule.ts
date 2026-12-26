import { FSRS6_DEFAULT_WEIGHTS, FSRS6Model } from 'ts-fsrs/models/fsrs-6';
import { addDays, daysBetween } from '../dates';
import type { Card, DateString, Millis, Review } from '../schema';
import { instantOf, zonedParts } from '../zones';

/**
 * When a card comes back. How well it is remembered comes from FSRS 6 (ts-fsrs, MIT). The short waits on
 * the first day, and which day is which, are ours.
 *
 * Everything is counted in days on the student's own clock. So a card answered late at night is a day old the
 * next morning, and a day with 23 or 25 hours is still one day.
 */

export type Rating = Review['rating'];
/** Everything `answerCard` writes, always together. */
export type Schedule = Pick<Card, 'state' | 'dueAt' | 'stability' | 'difficulty' | 'reps' | 'lapses' | 'lastReviewedAt' | 'learningStep' | 'lastRating'>;

export const UNSEEN: Schedule = {
  state: 'new', dueAt: null, stability: 0, difficulty: 0, reps: 0, lapses: 0, lastReviewedAt: null, learningStep: 0, lastRating: 0,
};
export const scheduleOf = ({ state, dueAt, stability, difficulty, reps, lapses, lastReviewedAt, learningStep, lastRating }: Schedule): Schedule =>
  ({ state, dueAt, stability, difficulty, reps, lapses, lastReviewedAt, learningStep, lastRating });

/** The chance of remembering a card on the day it comes back. */
const RETENTION = 0.9;
/** A course is over within a year. */
const MAX_DAYS = 365;
const MINUTE = 60_000;

const memory = FSRS6Model.create({ config: { weights: FSRS6_DEFAULT_WEIGHTS, enableShortTerm: true, numRelearningSteps: 1 } });
const memoryOf = ({ stability, difficulty }: Schedule) => (stability > 0 ? { stability, difficulty } : null);

/** Whole days since it was last answered. Never negative, whatever the device's clock did. */
const daysSince = (card: Schedule, at: Millis, zone: string): number =>
  card.lastReviewedAt === null ? 0 : Math.max(0, daysBetween(zonedParts(card.lastReviewedAt, zone).date, zonedParts(at, zone).date));

/** Minutes until it is shown again the same day, and the step it is then on. Undefined once it is ready to wait for days. */
function shortWait(card: Schedule, rating: Rating): { minutes: number; step: number } | undefined {
  if (card.state === 'review' || card.state === 'relearning') {
    if (rating === 1) return { minutes: 10, step: 0 };
    return card.state === 'relearning' && rating === 2 ? { minutes: 15, step: 0 } : undefined;
  }
  if (rating === 1) return { minutes: 1, step: 0 };
  const step = card.state === 'new' ? 0 : card.learningStep;
  if (rating === 2) return { minutes: step ? 10 : 6, step };
  return rating === 3 && step === 0 ? { minutes: 10, step: 1 } : undefined;
}

/** The card after this answer. */
export function schedule(card: Schedule, rating: Rating, now: Millis, zone: string): Schedule {
  const at = Math.max(now, card.lastReviewedAt ?? now);
  const elapsedDays = daysSince(card, at, zone);
  const step = (r: Rating) => memory.step({ memoryState: memoryOf(card), rating: r, elapsedDays });
  const { stability, difficulty } = step(rating);
  const next = {
    stability, difficulty, reps: card.reps + 1, lapses: card.lapses + (card.state === 'review' && rating === 1 ? 1 : 0), lastReviewedAt: at, lastRating: rating,
  };
  const wait = shortWait(card, rating);
  if (wait) {
    const learning = card.state === 'new' || card.state === 'learning';
    return { ...next, state: learning ? 'learning' : 'relearning', learningStep: wait.step, dueAt: at + wait.minutes * MINUTE };
  }
  const days = (r: Rating) => memory.nextInterval(step(r), RETENTION);
  let wanted = days(rating);
  if (card.state === 'review') {
    // An easier answer always waits longer than a harder one.
    const hard = Math.min(days(2), days(3));
    const good = Math.max(days(3), hard + 1);
    wanted = rating === 2 ? hard : rating === 3 ? good : Math.max(days(4), good + 1);
  }
  const date = addDays(zonedParts(at, zone).date, Math.min(MAX_DAYS, Math.max(1, wanted)));
  return { ...next, state: 'review', learningStep: 0, dueAt: middleOf(date, zone) };
}

/** Noon, so that it is still the same day after flying a few hours east or west. */
const middleOf = (date: DateString, zone: string): Millis => instantOf(date, '12:00', zone);

/** The last moment of the day it is now for the student. */
export const endOfToday = (now: Millis, zone: string): Millis => instantOf(addDays(zonedParts(now, zone).date, 1), '00:00', zone) - 1;
export const startOfToday = (now: Millis, zone: string): Millis => instantOf(zonedParts(now, zone).date, '00:00', zone);

/** Whether it should be answered some time today. New cards are not due: see `newCardsLeft`. */
export const isDue = (card: Pick<Card, 'state' | 'dueAt'>, now: Millis, zone: string): boolean =>
  card.state !== 'new' && card.dueAt !== null && card.dueAt <= endOfToday(now, zone);

/** The chance that it is remembered now, from 0 to 1. Zero for a card that was never answered. */
export function recall(card: Schedule, now: Millis, zone: string): number {
  const state = memoryOf(card);
  return state && card.reps ? memory.forgettingCurve(state, daysSince(card, now, zone)) : 0;
}

export type Answered = Pick<Review, 'id' | 'rating' | 'reviewedAt'>;
const inOrder = (a: Answered, b: Answered) => a.reviewedAt - b.reviewedAt || (a.id < b.id ? -1 : 1);

/** Works a card out again from its answers. */
export const replay = (answers: readonly Answered[], zone: string): Schedule =>
  [...answers].sort(inOrder).reduce<Schedule>((card, a) => schedule(card, a.rating, a.reviewedAt, zone), UNSEEN);
