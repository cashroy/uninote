import type { Database, DateString, Item, Task } from '@uninote/core';
import type { Covered, PrepTopic } from '@uninote/core/study';
import { byWeek, isDocument } from './sets';

export const prepTopics = (test: Pick<Task, 'prep'>, topics: readonly Covered[]): PrepTopic[] =>
  topics.map(({ id, level }) => ({ id, level, doneOn: test.prep[id] ?? null }));

/** Ticks a topic off for today, or takes the tick away. */
export const setDone = (db: Database, testId: string, topicId: string, on: DateString | null) =>
  db.tasks.update(testId, ({ prep }) => {
    const { [topicId]: _, ...rest } = prep;
    return { prep: on ? { ...rest, [topicId]: on } : rest };
  });

/** What a test can cover: documents, and cards and questions that belong to none. Past papers and outlines are not topics. */
export function coverable(items: readonly Item[], hasDocument: (item: Item) => boolean): Item[] {
  return items.filter((i) => (isDocument(i) ? i.kind !== 'past-paper' && i.kind !== 'outline' : !hasDocument(i))).sort(byWeek);
}
export const pastPapers = (items: readonly Item[]): Item[] => items.filter((i) => i.kind === 'past-paper').sort(byWeek);
