import {
  addDays, type Assessment, type Database, type DateString, dueInstant, type EventRecord, type NewRecord, type Patch, type Task, type TaskKind,
  type Term, termMoment, type Writer,
} from '@uninote/core';
import { nextAfterDone } from './repeat';

export const KINDS: { value: TaskKind; label: string }[] = [
  { value: 'todo', label: 'To-do' },
  { value: 'assignment', label: 'Assignment' },
  { value: 'test', label: 'Test' },
  { value: 'exam', label: 'Exam' },
];
export const kindLabel = (kind: TaskKind) => KINDS.find((k) => k.value === kind)!.label;

export const isLate = (task: Pick<Task, 'dueDate' | 'dueTime' | 'doneAt'>, now: number, zone: string) =>
  !task.doneAt && !!task.dueDate && dueInstant(task.dueDate, task.dueTime, zone) < now;

/** Soonest first. A day with no time comes after the times on that day, and no date comes last. */
export const byDue = (a: Pick<Task, 'dueDate' | 'dueTime' | 'createdAt'>, b: Pick<Task, 'dueDate' | 'dueTime' | 'createdAt'>) => {
  const key = (t: typeof a) => `${t.dueDate ?? '9999-99-99'}T${t.dueTime ?? '99:99'}`;
  return key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : a.createdAt - b.createdAt;
};

type TaskValues = Omit<NewRecord<'tasks'>, 'id'>;

/** The teaching week a due date falls in, kept on the task so that it can be found by week. */
async function weekOf(tx: Writer, dueDate: DateString | null | undefined, paperId: string | null | undefined, current: Term | null) {
  if (!dueDate) return null;
  const paper = paperId ? await tx.papers.get(paperId) : undefined;
  const term = (paper?.termId ? await tx.terms.get(paper.termId) : undefined) ?? current;
  return term ? termMoment(term, dueDate).week : null;
}

/** The weight of a task lives in the grades of its paper, so both places always show the same number. */
async function saveWeight(tx: Writer, task: Task, weight: number | null, titleBefore: string): Promise<void> {
  const linked = (await tx.assessments.list({ where: { taskId: task.id } }))[0];
  if (weight === null || !task.paperId) {
    // A mark is never thrown away because a weight was cleared.
    if (linked && linked.score === null) await tx.assessments.remove(linked.id);
    else if (linked) await tx.assessments.update(linked.id, { taskId: null });
  } else if (linked) {
    await tx.assessments.update(linked.id, { weight, paperId: task.paperId, ...(linked.title === titleBefore ? { title: task.title } : {}) });
  } else await tx.assessments.create({ paperId: task.paperId, title: task.title, weight, taskId: task.id });
}

export async function addTask(db: Database, values: TaskValues, weight: number | null, current: Term | null): Promise<Task> {
  return db.write(async (tx) => {
    const task = await tx.tasks.create({ ...values, week: await weekOf(tx, values.dueDate, values.paperId, current) });
    if (weight !== null) await saveWeight(tx, task, weight, task.title);
    return task;
  });
}

export async function changeTask(db: Database, id: string, values: Patch<'tasks'>, weight: number | null | undefined, current: Term | null): Promise<Task> {
  return db.write(async (tx) => {
    const before = await tx.tasks.get(id);
    const next = { ...before, ...values };
    const task = await tx.tasks.update(id, { ...values, week: await weekOf(tx, next.dueDate, next.paperId, current) });
    if (weight !== undefined) await saveWeight(tx, task, weight, before?.title ?? '');
    return task;
  });
}

/** Deletes a task, and its line in the grades unless that has a mark. Returns the undo. */
export async function removeTask(db: Database, id: string): Promise<() => Promise<void>> {
  const linked = await db.write(async (tx) => {
    const list: Assessment[] = (await tx.assessments.list({ where: { taskId: id } })).filter((a) => a.score === null);
    for (const a of list) await tx.assessments.remove(a.id);
    await tx.tasks.remove(id);
    return list;
  });
  return () => db.write(async (tx) => {
    await tx.tasks.restore(id);
    for (const a of linked) await tx.assessments.restore(a.id);
  });
}

/** The next in a series, made ahead of time by nobody: it appears when the one before is ticked. */
async function makeNext(tx: Writer, task: Task, today: DateString): Promise<Task | null> {
  const dueDate = task.repeat && task.dueDate && nextAfterDone(task.repeat, task.dueDate, today);
  if (!dueDate) return null;
  const seriesId = task.seriesId ?? task.id;
  // The same id on every device, so ticking it in two places makes one, not two.
  const id = `${seriesId}~${dueDate}`;
  const there = await tx.tasks.get(id, { deleted: 'include' });
  if (there && !there.deletedAt) return there;
  if (there) return tx.tasks.put(id, { ...there, doneAt: null });
  const paper = task.paperId ? await tx.papers.get(task.paperId) : undefined;
  const term = paper?.termId ? await tx.terms.get(paper.termId) : undefined;
  const { paperId, kind, title, dueTime, details, repeat, coverage } = task;
  return tx.tasks.create({
    id, seriesId, dueDate, paperId, kind, title, dueTime, details, repeat, coverage, week: term ? termMoment(term, dueDate).week : null,
  });
}

/** Ticks a task. A repeating one makes its next. */
export async function finishTask(db: Database, id: string, today: DateString): Promise<{ next: Task | null }> {
  return db.write(async (tx) => {
    const task = await tx.tasks.update(id, { doneAt: Date.now() });
    return { next: await makeNext(tx, task, today) };
  });
}

/** Takes a tick back, and the next one with it if nothing has happened to it yet. */
export async function reopenTask(db: Database, id: string): Promise<void> {
  await db.write(async (tx) => {
    const task = await tx.tasks.update(id, { doneAt: null });
    if (!task.repeat || !task.dueDate) return;
    const seriesId = task.seriesId ?? task.id;
    for (const later of await tx.tasks.list()) {
      const untouched = later.seriesId === seriesId && !later.doneAt && later.dueDate! > task.dueDate && later.id === `${seriesId}~${later.dueDate}`;
      if (untouched && later.title === task.title && later.details === task.details) await tx.tasks.remove(later.id);
    }
  });
}

/** Moves a repeating task on without ticking it. */
export const skipTask = (db: Database, task: Task, today: DateString) =>
  db.write(async (tx) => {
    const next = task.repeat && task.dueDate && nextAfterDone(task.repeat, task.dueDate, today);
    if (next) await tx.tasks.update(task.id, { dueDate: next });
    return next || null;
  });

// ---- the list

export type Entry = { type: 'task'; task: Task } | { type: 'event'; event: EventRecord };
export interface Group {
  id: 'late' | 'today' | 'tomorrow' | 'week' | 'next' | 'later' | 'someday';
  label: string;
  entries: Entry[];
}

/** Open tasks and coming events, in the order they need attention. */
export function groupPlan(tasks: readonly Task[], events: readonly EventRecord[], now: number, today: DateString, zone: string): Group[] {
  const groups: Group[] = [
    { id: 'late', label: 'Overdue', entries: [] }, { id: 'today', label: 'Today', entries: [] }, { id: 'tomorrow', label: 'Tomorrow', entries: [] },
    { id: 'week', label: 'Next 7 days', entries: [] }, { id: 'next', label: 'The week after', entries: [] }, { id: 'later', label: 'Later', entries: [] },
    { id: 'someday', label: 'No date', entries: [] },
  ];
  const put = (id: Group['id'], entry: Entry) => groups.find((g) => g.id === id)!.entries.push(entry);
  const slot = (date: DateString): Group['id'] =>
    date <= today ? 'today' : date === addDays(today, 1) ? 'tomorrow' : date <= addDays(today, 7) ? 'week' : date <= addDays(today, 14) ? 'next' : 'later';
  for (const task of tasks) if (!task.doneAt) put(isLate(task, now, zone) ? 'late' : task.dueDate ? slot(task.dueDate) : 'someday', { type: 'task', task });
  for (const event of events) {
    const over = dueInstant(event.endDate, event.endTime ?? null, zone) < now;
    if (!over) put(slot(event.startDate), { type: 'event', event });
  }
  const at = (e: Entry) => (e.type === 'task' ? e.task : { dueDate: e.event.startDate, dueTime: e.event.startTime, createdAt: e.event.createdAt });
  for (const g of groups) g.entries.sort((a, b) => byDue(at(a), at(b)));
  return groups.filter((g) => g.entries.length);
}

/**
 * What to work on first, and why. Soon beats far, a heavy piece of work beats a light one, and late beats
 * everything. A plain rule, so that the reason can always be shown.
 */
export function suggest(tasks: readonly Task[], weightOf: (taskId: string) => number | null, now: number, zone: string): Task | null {
  const DAY = 86_400_000;
  const score = (t: Task) => {
    if (!t.dueDate) return 0;
    const days = (dueInstant(t.dueDate, t.dueTime, zone) - now) / DAY;
    // Weight not known: a test or exam is probably worth more than an assignment.
    const weight = weightOf(t.id) ?? { exam: 30, test: 15, assignment: 10, todo: 2 }[t.kind];
    if (days < 0) return 1000 + weight + Math.max(-60, days);
    // Bigger work needs starting earlier: 50% matters from about three weeks out, 5% from a few days.
    return (weight + 5) / (days + 1);
  };
  const open = tasks.filter((t) => !t.doneAt);
  return open.reduce<Task | null>((best, t) => (!best || score(t) > score(best) || (score(t) === score(best) && byDue(t, best) < 0) ? t : best), null);
}
