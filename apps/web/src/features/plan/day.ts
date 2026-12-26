import type { ClassRecord, DateString, EventRecord, Task, Term } from '@uninote/core';
import { comingDates } from './repeat';
import { byDue } from './tasks';
import { classesOn } from './timetable';

export interface Day {
  date: DateString;
  tasks: Task[];
  /** Later dates of something that repeats. They become real when the one before is ticked. */
  coming: Task[];
  events: EventRecord[];
  classes: ClassRecord[];
}

/** What is on each of some days in a row. */
export function daysOf(
  dates: readonly DateString[],
  plan: { tasks: readonly Task[]; events: readonly EventRecord[]; classes: readonly ClassRecord[] },
  terms: readonly Term[], term: Term | null,
): Day[] {
  const [from, to] = [dates[0]!, dates.at(-1)!];
  const coming = new Map<DateString, Task[]>();
  for (const task of plan.tasks) {
    if (!task.repeat || !task.dueDate || task.doneAt) continue;
    for (const date of comingDates(task.repeat, task.dueDate, from, to)) coming.set(date, [...(coming.get(date) ?? []), task]);
  }
  return dates.map((date) => ({
    date,
    tasks: plan.tasks.filter((t) => t.dueDate === date).sort(byDue),
    coming: coming.get(date) ?? [],
    events: plan.events.filter((e) => e.startDate <= date && e.endDate >= date).sort((a, b) => ((a.startTime ?? '') < (b.startTime ?? '') ? -1 : 1)),
    classes: classesOn(plan.classes, date, terms, term),
  }));
}
