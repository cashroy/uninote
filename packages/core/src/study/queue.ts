import type { Card, Millis } from '../schema';
import { isDue, recall } from './schedule';

/** The order of a review session. Pure, so that the screen only has to show the next card. */

export interface Queue {
  /** Still to come, in order. */
  cards: readonly Card[];
  /** Answered today and coming back in a few minutes, soonest first. */
  soon: readonly Card[];
}

const byDue = (a: Card, b: Card) => (a.dueAt ?? 0) - (b.dueAt ?? 0) || (a.id < b.id ? -1 : 1);
const isShort = (card: Card) => card.state === 'learning' || card.state === 'relearning';

/** Spreads `few` evenly through `many`. */
function mix<T>(many: readonly T[], few: readonly T[]): T[] {
  if (!few.length) return [...many];
  const every = many.length / (few.length + 1);
  const out: T[] = [];
  let next = 0;
  for (const [i, item] of many.entries()) {
    while (next < few.length && i >= every * (next + 1)) out.push(few[next++]!);
    out.push(item);
  }
  return [...out, ...few.slice(next)];
}

/** What is due today, the longest waiting first, with up to `fresh` new cards in between. Give the new ones in the order wanted. */
export function dueQueue(cards: readonly Card[], fresh: number, now: Millis, zone: string): Queue {
  const due = cards.filter((c) => isDue(c, now, zone));
  return {
    cards: mix(due.filter((c) => !isShort(c)).sort(byDue), cards.filter((c) => c.state === 'new').slice(0, Math.max(0, fresh))),
    soon: due.filter(isShort).sort(byDue),
  };
}

/** Every card, due or not, the least well known first. For the days before a test. */
export const wholeQueue = (cards: readonly Card[], now: Millis, zone: string): Queue => ({
  cards: cards.map((card, at) => ({ card, at, chance: recall(card, now, zone) })).sort((a, b) => a.chance - b.chance || a.at - b.at).map((c) => c.card),
  soon: [],
});

/** A short wait that is over comes first. When only short waits are left, there is no need to sit them out. */
export function nextCard({ cards, soon }: Queue, now: Millis): Card | undefined {
  const [first] = soon;
  return first && ((first.dueAt ?? 0) <= now || !cards.length) ? first : cards[0];
}
export const leftIn = ({ cards, soon }: Queue): number => cards.length + soon.length;

/** After an answer. `card` is as it is now. */
export function answered({ cards, soon }: Queue, card: Card): Queue {
  const others = soon.filter((c) => c.id !== card.id);
  return { cards: cards.filter((c) => c.id !== card.id), soon: isShort(card) ? [...others, card].sort(byDue) : others };
}
/** Without a card that was deleted, or with one that was edited. */
export const without = ({ cards, soon }: Queue, id: string): Queue => ({ cards: cards.filter((c) => c.id !== id), soon: soon.filter((c) => c.id !== id) });
