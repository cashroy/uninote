import { type Database, type Paper, type Task } from '@uninote/core';
import { useToast } from '@uninote/ui';
import { useMemo } from 'react';
import { useDb, useLibrary, useLive, useWords } from '../../data';
import { usePlanClock } from './clock';
import { finishTask, removeTask, reopenTask, skipTask } from './tasks';

/** Everything in the plan, leaving out archived papers. Undefined while loading. */
export function usePlan() {
  const { papers } = useLibrary();
  const all = useLive(async (db) => {
    const [tasks, events, classes, assessments, sessions] = await Promise.all([
      db.tasks.list(), db.events.list(), db.classes.list(), db.assessments.list(), db.focusSessions.list(),
    ]);
    return { tasks, events, classes, assessments, sessions };
  }, []);
  return useMemo(() => {
    if (!all) return undefined;
    const paperOf = new Map(papers.map((p) => [p.id, p]));
    const shown = <R extends { paperId: string | null }>(list: R[]) => list.filter((r) => r.paperId === null || paperOf.has(r.paperId));
    const weights = new Map(all.assessments.flatMap((a) => (a.taskId ? [[a.taskId, a.weight] as const] : [])));
    return {
      tasks: shown(all.tasks), events: shown(all.events), classes: shown(all.classes), sessions: all.sessions,
      paperOf: (id: string | null): Paper | undefined => (id ? paperOf.get(id) : undefined),
      weightOf: (taskId: string): number | null => weights.get(taskId) ?? null,
    };
  }, [all, papers]);
}
export type Plan = NonNullable<ReturnType<typeof usePlan>>;

/** Choices for a paper picker, with "none" first. */
export function usePaperOptions(none?: string) {
  const { papers } = useLibrary();
  const { one } = useWords();
  return [{ value: '', label: none ?? `No ${one}` }, ...papers.map((p) => ({ value: p.id, label: p.name }))];
}

/** Things done to a task from any screen, each with its undo. */
export function useTaskActions() {
  const db: Database = useDb();
  const toast = useToast();
  const { today, relative } = usePlanClock(60_000);
  return {
    toggle: async (task: Task) => {
      if (task.doneAt) return reopenTask(db, task.id);
      const { next } = await finishTask(db, task.id, today);
      toast({
        text: next ? `Done. The next one is ${lower(relative(next.dueDate!))}` : `${short(task.title)} is done`,
        undo: () => reopenTask(db, task.id),
      });
    },
    remove: async (task: Task) => {
      const undo = await removeTask(db, task.id);
      toast({ text: `${short(task.title)} deleted`, undo });
    },
    move: async (task: Task, dueDate: string) => {
      const { dueDate: before } = task;
      await db.tasks.update(task.id, { dueDate });
      toast({ text: `Moved to ${lower(relative(dueDate))}`, undo: () => db.tasks.update(task.id, { dueDate: before }) });
    },
    skip: async (task: Task) => {
      const next = await skipTask(db, task, today);
      toast(next
        ? { text: `Moved to ${lower(relative(next))}`, undo: () => db.tasks.update(task.id, { dueDate: task.dueDate }) }
        : { text: 'That was the last one. Tick it or delete it.' });
    },
  };
}

export const short = (title: string) => (title.length > 40 ? `${title.slice(0, 38).trimEnd()}…` : title);
/** For the middle of a sentence: `tomorrow`, but still `Friday`. */
export const lower = (when: string) => (/^(Today|Tomorrow|Yesterday)$/.test(when) ? when.toLowerCase() : when);
