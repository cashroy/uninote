import { type Card, type Database, deviceZone, listPapers, type Paper } from '@uninote/core';
import { covered, dueQueue, type Queue, type Rating, schedule, settleCards, topicFinder, wholeQueue } from '@uninote/core/study';
import { readStudy } from './useStudy';

export interface Scope {
  deck: string | null;
  paper: string | null;
  test: string | null;
  topic: string | null;
  all: boolean;
}

export interface Session {
  title: string;
  /** Where to go when it was opened by its address. */
  paper: Paper | undefined;
  queue: Queue;
  /** Every card in this scope. */
  total: number;
  /** New cards that today's limit keeps back. */
  heldBack: number;
  /** When the next card comes back after today, if there is one. */
  nextAt: number | null;
}

/** Collects the cards for a session. `extra` lets more new cards in than the daily limit. Undefined when what it was about is gone. */
export async function openSession(db: Database, scope: Scope, perDay: number, extra: number): Promise<Session | undefined> {
  const [now, zone] = [Date.now(), deviceZone()];
  await settleCards(db, now, zone).catch((error: unknown) => console.warn(error));
  const deck = scope.deck ? await db.decks.get(scope.deck) : undefined;
  const test = scope.test ? await db.tasks.get(scope.test) : undefined;
  const paperId = deck?.paperId ?? test?.paperId ?? scope.paper;
  if ((scope.deck && !deck) || (scope.test && !test)) return undefined;
  const paper = paperId ? await db.papers.get(paperId) : undefined;
  if (paperId && !paper) return undefined;
  const study = await readStudy(db, paper ? [paper.id] : (await listPapers(db)).map((p) => p.id), perDay, now, zone);
  let cards = study.cards;
  let title = paper ? paper.name : 'Cards';
  if (deck) [cards, title] = [cards.filter((c) => c.deckId === deck.id), deck.title];
  if (test) {
    const topics = covered(study, test.coverage, now, zone).filter((t) => !scope.topic || t.id === scope.topic);
    const ids = new Set(topics.flatMap((t) => t.cardIds));
    [cards, title] = [cards.filter((c) => ids.has(c.id)), scope.topic && topics[0] ? topics[0].title : test.title];
  } else if (scope.topic) {
    const find = topicFinder(study);
    cards = cards.filter((c) => find.card(c)?.id === scope.topic);
    title = study.items.find((i) => i.id === scope.topic)?.title ?? title;
  }
  const fresh = study.freshLeft + extra;
  const later = cards.flatMap((c) => (c.dueAt !== null && c.dueAt > now ? [c.dueAt] : []));
  return {
    title, paper, total: cards.length,
    queue: scope.all ? wholeQueue(cards, now, zone) : dueQueue(cards, fresh, now, zone),
    heldBack: scope.all ? 0 : Math.max(0, cards.filter((c) => c.state === 'new').length - fresh),
    nextAt: later.length ? Math.min(...later) : null,
  };
}

/** `10 min`, `3 days`, `2 months`: how long until a card comes back if this is the answer. */
export function waitWords(card: Card, rating: Rating, now: number, zone = deviceZone()): string {
  const { state, dueAt, lastReviewedAt } = schedule(card, rating, now, zone);
  const minutes = Math.round((dueAt! - lastReviewedAt!) / 60_000);
  if (state !== 'review') return `${minutes} min`;
  const days = Math.max(1, Math.round(minutes / 1440));
  if (days < 31) return days === 1 ? '1 day' : `${days} days`;
  const months = Math.round(days / 30.4);
  return months === 1 ? '1 month' : `${months} months`;
}
