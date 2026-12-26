import type { Attempt, Card, Deck, Item, Millis, Quiz, SourceRef } from '../schema';
import { lastMarks } from './attempts';
import { recall } from './schedule';

/**
 * What a student knows, by topic. Only from answers they gave: each card and question counts by its last answer,
 * and what was never tried counts as not tried. When that is too little to say anything, it says so.
 *
 * A topic is the document something came from, which is also what a test covers. Without one it is the topic
 * written on the question, or the name of its deck or quiz.
 */

export type Level =
  /** Nothing tried yet. */
  | 'untried'
  /** Something was tried, but too little to say. */
  | 'unsure'
  | 'weak' | 'mixed' | 'strong';

export interface Topic {
  id: string;
  /** The document, if there is one. */
  itemId: string | null;
  title: string;
  cards: number;
  questions: number;
  /** Cards and questions together. */
  total: number;
  tried: number;
  /** Right the last time, and for a card, recent enough to still be known. */
  known: number;
  level: Level;
}

export interface StudyData {
  items: readonly Pick<Item, 'id' | 'title'>[];
  decks: readonly Deck[];
  cards: readonly Card[];
  quizzes: readonly Quiz[];
  attempts: readonly Attempt[];
}

/** Below this chance of being remembered, an old right answer no longer counts. */
const FADED = 0.7;
export const isKnown = (card: Card, now: Millis, zone: string): boolean => card.lastRating > 1 && recall(card, now, zone) >= FADED;

export function levelOf({ total, tried, known }: Pick<Topic, 'total' | 'tried' | 'known'>): Level {
  if (!tried) return 'untried';
  if (tried < 5 && !(tried >= 3 && tried === total)) return 'unsure';
  const share = known / tried;
  if (share < 0.6) return 'weak';
  // Knowing a few of many well is not knowing the topic.
  return share >= 0.85 && tried >= total / 2 ? 'strong' : 'mixed';
}

/** Says which topic each card and question belongs to. */
export function topicFinder({ items, decks }: Pick<StudyData, 'items' | 'decks'>) {
  const titles = new Map(items.map((i) => [i.id, i.title]));
  const deckOf = new Map(decks.map((d) => [d.id, d]));
  const place = (own: SourceRef | null, around: readonly SourceRef[], topic: string, title: string): Pick<Topic, 'id' | 'itemId' | 'title'> => {
    const itemId = own?.itemId ?? (around.length === 1 ? around[0]!.itemId : undefined);
    const found = itemId === undefined ? undefined : titles.get(itemId);
    if (itemId !== undefined && found !== undefined) return { id: itemId, itemId, title: found };
    const name = topic.trim() || title;
    return { id: `~${name.toLowerCase()}`, itemId: null, title: name };
  };
  return {
    card: (card: Card) => {
      const deck = deckOf.get(card.deckId);
      return deck && place(card.source, deck.sources, '', deck.title);
    },
    question: (quiz: Quiz, question: Quiz['questions'][number]) => place(question.source, quiz.sources, question.topic, quiz.title),
  };
}

/** Every topic that has a card or a question. */
export function mastery(data: StudyData, now: Millis, zone: string): Topic[] {
  const topics = new Map<string, Topic>();
  const find = topicFinder(data);
  const count = (place: Pick<Topic, 'id' | 'itemId' | 'title'> | undefined, kind: 'cards' | 'questions', known: boolean | null) => {
    if (!place) return;
    const topic = topics.get(place.id) ?? { ...place, cards: 0, questions: 0, total: 0, tried: 0, known: 0, level: 'untried' as const };
    topics.set(place.id, topic);
    topic[kind]++;
    topic.total++;
    if (known !== null) topic.tried++;
    if (known) topic.known++;
  };
  for (const card of data.cards) count(find.card(card), 'cards', card.reps ? isKnown(card, now, zone) : null);
  const marks = lastMarks(data.attempts);
  for (const quiz of data.quizzes) for (const q of quiz.questions) count(find.question(quiz, q), 'questions', marks.get(q.id) ?? null);
  return [...topics.values()].map((t) => ({ ...t, level: levelOf(t) }));
}

const NEED: Record<Level, number> = { weak: 0, unsure: 1, mixed: 2, untried: 3, strong: 4 };
/** What needs work first. */
export const byNeed = (a: Topic, b: Topic) => NEED[a.level] - NEED[b.level] || a.known / (a.tried || 1) - b.known / (b.tried || 1) || (a.title < b.title ? -1 : 1);

export interface Covered extends Topic {
  cardIds: string[];
  questionIds: string[];
}

/** What there is to study for each item a test covers, in the order given. Items that are gone are left out. */
export function covered(data: Omit<StudyData, 'items'> & { items: readonly Item[] }, coverage: readonly string[], now: Millis, zone: string): Covered[] {
  const find = topicFinder(data);
  const marks = lastMarks(data.attempts);
  const cards = data.cards.map((card) => ({ card, topic: find.card(card)?.id }));
  const questions = data.quizzes.flatMap((quiz) => quiz.questions.map((q) => ({ id: q.id, quizId: quiz.id, topic: find.question(quiz, q).id })));
  return coverage.flatMap((id): Covered[] => {
    const item = data.items.find((i) => i.id === id);
    if (!item) return [];
    const ownCards = cards.filter((c) => (item.type === 'deck' ? c.card.deckId === item.deckId : c.topic === id)).map((c) => c.card);
    const questionIds = questions.filter((q) => (item.type === 'quiz' ? q.quizId === item.quizId : q.topic === id)).map((q) => q.id);
    const counts = {
      total: ownCards.length + questionIds.length,
      tried: ownCards.filter((c) => c.reps).length + questionIds.filter((q) => marks.has(q)).length,
      known: ownCards.filter((c) => c.reps && isKnown(c, now, zone)).length + questionIds.filter((q) => marks.get(q)).length,
    };
    return [{ id, itemId: id, title: item.title, cards: ownCards.length, questions: questionIds.length, ...counts, level: levelOf(counts), cardIds: ownCards.map((c) => c.id), questionIds }];
  });
}
