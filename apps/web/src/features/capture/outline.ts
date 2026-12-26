import type { FoundAssessment, OutlineKind } from '@uninote/ai';
import type { Assessment, Database, Reader, Task } from '@uninote/core';

/** One line of the list the student goes through before anything is saved. */
export interface Row {
  key: number;
  include: boolean;
  title: string;
  kind: OutlineKind;
  /** As typed. */
  weight: string;
  date: string;
  time: string;
  week: number | null;
  /** What it was called in the outline. Stays the same when renamed, so reading it again finds it. */
  slug: string;
  found: FoundAssessment | null;
}

const slugOf = (title: string) => title.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
let count = 0;
export const rowOf = (found: FoundAssessment | null): Row => ({
  key: ++count, include: true, title: found?.title ?? '', kind: found?.kind ?? 'assignment', weight: found?.weight != null ? String(found.weight) : '', date: found?.date ?? '',
  time: found?.time ?? '', week: found?.week ?? null, slug: slugOf(found?.title ?? ''), found,
});

/** A number from 0 to 100, null when left empty, or undefined when it is neither. */
export function weightOf(text: string): number | null | undefined {
  const clean = text.replace('%', '').replace(',', '.').trim();
  if (!clean) return null;
  const n = Number(clean);
  return n >= 0 && n <= 100 ? n : undefined;
}

interface Before {
  tasks: Task[];
  assessments: Assessment[];
}
async function matcher(db: Reader, paperId: string, itemId: string) {
  const [tasks, assessments] = await Promise.all([db.tasks.list({ where: { paperId } }), db.assessments.list({ where: { paperId } })]);
  const used = new Set<string>();
  return (row: Row): { task: Task | undefined; assessment: Assessment | undefined; externalId: string } => {
    const slug = row.slug || slugOf(row.title);
    const externalId = `outline:${itemId}:${slug}`;
    const names = [slug, slugOf(row.title)];
    const free = <T extends { id: string }>(list: T[], test: (r: T) => boolean) => list.find((r) => !used.has(r.id) && test(r));
    const task = free(tasks, (t) => t.externalId === externalId) ?? free(tasks, (t) => t.kind !== 'todo' && names.includes(slugOf(t.title)));
    const assessment = free(assessments, (a) => !!task && a.taskId === task.id) ?? free(assessments, (a) => names.includes(slugOf(a.title)));
    if (task) used.add(task.id);
    if (assessment) used.add(assessment.id);
    return { task, assessment, externalId };
  };
}

/** Which rows are already in the plan, so the student knows saving will update them. */
export async function alreadySaved(db: Reader, paperId: string, itemId: string, rows: readonly Row[]): Promise<Set<number>> {
  const find = await matcher(db, paperId, itemId);
  return new Set(rows.filter((r) => {
    const { task, assessment } = find(r);
    return task ?? assessment;
  }).map((r) => r.key));
}

/**
 * Saves the ticked rows as tasks and assessments. One that is already there is updated and not repeated.
 * Marks, notes and whether it is done are never touched, and nothing is emptied because the outline left it out.
 */
export async function saveOutline(db: Database, { paperId, itemId, rows }: { paperId: string; itemId: string; rows: readonly Row[] }): Promise<{ added: number; updated: number; undo: () => Promise<unknown> }> {
  const before: Before = { tasks: [], assessments: [] };
  const made: { tasks: string[]; assessments: string[] } = { tasks: [], assessments: [] };
  let [added, updated] = [0, 0];
  await db.write(async (tx) => {
    // In the order of the outline, which is usually the order of the year.
    let position = Math.max(0, ...(await tx.assessments.list({ where: { paperId } })).map((a) => a.position));
    const find = await matcher(tx, paperId, itemId);
    for (const row of rows) {
      const title = row.title.trim();
      if (!row.include || !title) continue;
      const weight = weightOf(row.weight) ?? null;
      const { task, assessment, externalId } = find(row);
      let taskId = task?.id ?? null;
      const facts = {
        title, kind: row.kind === 'other' ? ('assignment' as const) : row.kind, ...(row.date ? { dueDate: row.date, dueTime: row.time || null } : {}), ...(row.week ? { week: row.week } : {}),
      };
      if (task) {
        before.tasks.push(task);
        await tx.tasks.update(task.id, { ...facts, ...(task.externalId ? {} : { source: 'outline' as const, externalId }) });
      } else if (row.kind !== 'other' || row.date || weight === null) {
        // Marks for turning up have no day to do anything on, so they only count toward the grade.
        taskId = (await tx.tasks.create({ paperId, source: 'outline', externalId, ...facts })).id;
        made.tasks.push(taskId);
      }
      if (assessment) {
        before.assessments.push(assessment);
        await tx.assessments.update(assessment.id, { title, taskId, ...(weight === null ? {} : { weight }) });
      } else if (weight !== null) {
        made.assessments.push((await tx.assessments.create({ paperId, title, weight, taskId, position: ++position })).id);
      }
      if (task ?? assessment) updated++;
      else added++;
    }
  });
  const undo = () =>
    db.write(async (tx) => {
      for (const id of made.tasks) await tx.tasks.remove(id);
      for (const id of made.assessments) await tx.assessments.remove(id);
      for (const { id, title, kind, dueDate, dueTime, week, source, externalId } of before.tasks) await tx.tasks.update(id, { title, kind, dueDate, dueTime, week, source, externalId });
      for (const { id, title, weight, taskId } of before.assessments) await tx.assessments.update(id, { title, weight, taskId });
    });
  return { added, updated, undo };
}
