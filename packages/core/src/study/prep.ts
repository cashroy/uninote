import { addDays, daysBetween } from '../dates';
import type { DateString } from '../schema';
import type { Level } from './mastery';

/**
 * A day by day plan up to a test. It is worked out again each day from what is left, so missing a day only moves
 * things along, and nothing is ever overdue. The rule is plain on purpose:
 *
 *  1. Go over each topic once, in the order given.
 *  2. Then go over again the ones that turned out weak.
 *  3. With six days or more, one day is for practice under time. With three or more, the last is for loose ends.
 */

export interface PrepTopic {
  id: string;
  level: Level;
  /** The day it was ticked off. */
  doneOn: DateString | null;
}

export interface PrepDay {
  date: DateString;
  topics: { id: string; done: boolean; again: boolean }[];
  timed: boolean;
  /** Go over what went wrong, and nothing new. */
  last: boolean;
}

/** Starting sooner than this mostly means forgetting it again. */
export const LONGEST = 21;

/** Every day from now (or three weeks before) until the day before the test. Empty when the test is today or over. */
export function planPrep(topics: readonly PrepTopic[], today: DateString, testDate: DateString): PrepDay[] {
  const earliest = addDays(testDate, -LONGEST);
  const first = earliest > today ? earliest : today;
  const count = daysBetween(first, testDate);
  if (count < 1) return [];
  const days: PrepDay[] = Array.from({ length: count }, (_, i) => ({ date: addDays(first, i), topics: [], timed: false, last: count > 1 && i === count - 1 }));
  if (count >= 6) days[count - 2]!.timed = true;
  const open = days.slice(0, count >= 6 ? -2 : count >= 3 ? -1 : undefined);

  const doneToday = topics.filter((t) => t.doneOn === today);
  const todo = [
    ...topics.filter((t) => !t.doneOn).map((t) => ({ id: t.id, done: false, again: false })),
    ...topics.filter((t) => t.doneOn && t.doneOn !== today && t.level === 'weak').map((t) => ({ id: t.id, done: false, again: true })),
  ];
  const share = Math.ceil((todo.length + (first === today ? doneToday.length : 0)) / open.length);
  let at = 0;
  for (const day of open) {
    if (day.date === today) day.topics.push(...doneToday.map((t) => ({ id: t.id, done: true, again: false })));
    while (day.topics.length < share && at < todo.length) day.topics.push(todo[at++]!);
  }
  return days;
}
