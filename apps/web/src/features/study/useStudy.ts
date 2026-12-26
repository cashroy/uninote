import type { Attempt, Card, Database, DateString, Deck, Item, Paper, Quiz, Reader, Task } from '@uninote/core';
import { deviceZone } from '@uninote/core';
import { dueQueue, leftIn, mastery, missedQuestions, newCardsLeft, scoreOf, settleCards, type Topic } from '@uninote/core/study';
import { useEffect, useMemo } from 'react';
import { useDb, useLibrary, useLive } from '../../data';

/** Everything there is to study, in one paper or in all that are not archived. */
export interface Study {
  decks: Deck[];
  /** In the order they are learned: by deck, then as they are in it. */
  cards: Card[];
  quizzes: Quiz[];
  attempts: Attempt[];
  items: Item[];
  /** Tests and exams that are not ticked off. */
  tests: Task[];
  /** How many new cards may still be started today, over every paper. */
  freshLeft: number;
}

/** `papers` are the ones to look in. */
export async function readStudy(db: Reader, papers: readonly string[], perDay: number, now: number, zone: string): Promise<Study> {
  const from = async <T extends 'decks' | 'quizzes' | 'attempts' | 'items' | 'tasks'>(table: T) =>
    (papers.length === 1 ? await db[table].list({ where: { paperId: papers[0]! } as never }) : (await db[table].list()).filter((r) => papers.includes(r.paperId as string)));
  const [decks, quizzes, attempts, items, tasks, freshLeft] = await Promise.all([
    from('decks') as Promise<Deck[]>, from('quizzes') as Promise<Quiz[]>, from('attempts') as Promise<Attempt[]>, from('items') as Promise<Item[]>, from('tasks') as Promise<Task[]>,
    newCardsLeft(db, perDay, now, zone),
  ]);
  decks.sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
  const order = new Map(decks.map((d, i) => [d.id, i]));
  const cards = (papers.length === 1 ? (await Promise.all(decks.map((d) => db.cards.list({ where: { deckId: d.id } })))).flat() : (await db.cards.list()).filter((c) => order.has(c.deckId)));
  return {
    decks, quizzes, attempts, items, freshLeft,
    cards: cards.sort((a, b) => order.get(a.deckId)! - order.get(b.deckId)! || a.position - b.position || a.createdAt - b.createdAt),
    tests: tasks.filter((t) => (t.kind === 'test' || t.kind === 'exam') && !t.doneAt),
  };
}

let settling: { db: Database; at: number } | null = null;
/** Puts right what two devices did at once. Once a minute is plenty, however many screens ask. */
export async function settleOnce(db: Database): Promise<void> {
  if (settling?.db === db && Date.now() - settling.at < 60_000) return;
  settling = { db, at: Date.now() };
  await settleCards(db, Date.now(), deviceZone()).catch((error: unknown) => console.warn(error));
}

/** Undefined while loading. */
export function useStudy(paper?: Paper): Study | undefined {
  const db = useDb();
  const { papers, settings, today } = useLibrary();
  const ids = paper ? paper.id : papers.map((p) => p.id).join();
  useEffect(() => void settleOnce(db), [db]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `today` is there to count again on a new day.
  return useLive((db) => readStudy(db, ids ? ids.split(',') : [], settings.newCardsPerDay, Date.now(), deviceZone()), [ids, settings.newCardsPerDay, today]);
}

export interface Due {
  due: number;
  /** New cards that can be started today. */
  fresh: number;
  /** New cards altogether. */
  unseen: number;
}
export function dueIn(cards: readonly Card[], freshLeft: number, now = Date.now(), zone = deviceZone()): Due {
  const unseen = cards.filter((c) => c.state === 'new').length;
  return { due: leftIn(dueQueue(cards, 0, now, zone)), fresh: Math.min(freshLeft, unseen), unseen };
}

export type Next =
  | { kind: 'attempt'; attempt: Attempt }
  | { kind: 'cards'; due: number; fresh: number }
  | { kind: 'missed'; paperId: string; questionIds: string[] }
  | { kind: 'quiz'; quiz: Quiz }
  | { kind: 'done'; next: number | null }
  | { kind: 'empty' };

export const openAttempts = (attempts: readonly Attempt[]) => attempts.filter((a) => !a.finishedAt).sort((a, b) => b.startedAt - a.startedAt);

/** The one thing to do next. A plain order: a clock that is running, cards, what was begun, what was missed, what is new. */
export function nextUp(study: Study): Next {
  if (!study.cards.length && !study.quizzes.some((q) => q.questions.length)) return { kind: 'empty' };
  const [begun, timed] = [openAttempts(study.attempts)[0], openAttempts(study.attempts).find((a) => a.minutes)];
  if (timed) return { kind: 'attempt', attempt: timed };
  const { due, fresh } = dueIn(study.cards, study.freshLeft);
  if (due + fresh) return { kind: 'cards', due, fresh };
  if (begun) return { kind: 'attempt', attempt: begun };
  // One sitting belongs to one paper, so the one with the most to put right.
  const [missed] = [...new Set(study.quizzes.map((q) => q.paperId))]
    .map((paperId) => ({ paperId, questionIds: missedQuestions(study.quizzes.filter((q) => q.paperId === paperId), study.attempts).map((q) => q.id) }))
    .sort((a, b) => b.questionIds.length - a.questionIds.length);
  if (missed?.questionIds.length) return { kind: 'missed', ...missed };
  const tried = new Set(study.attempts.map((a) => a.quizId));
  const quiz = study.quizzes.find((q) => q.questions.length && !tried.has(q.id));
  if (quiz) return { kind: 'quiz', quiz };
  const dates = study.cards.flatMap((c) => (c.dueAt === null ? [] : [c.dueAt]));
  return { kind: 'done', next: dates.length ? Math.min(...dates) : null };
}

export const useTopics = (study: Study | undefined, today: DateString): Topic[] | undefined =>
  // A new day fades what was known, though nothing in the database changed.
  useMemo(() => (study && today ? mastery(study, Date.now(), deviceZone()) : undefined), [study, today]);

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const lastFinished = (attempts: readonly Attempt[], quizId: string) =>
  attempts.filter((a) => a.quizId === quizId && a.finishedAt).sort((a, b) => b.finishedAt! - a.finishedAt!)[0];
export const scoreWords = (attempt: Attempt) => {
  const { right, asked, unmarked } = scoreOf(attempt);
  return `${right} of ${asked} right${unmarked ? `, ${unmarked} to mark` : ''}`;
};
