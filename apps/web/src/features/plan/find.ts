import type { AskContext, AskResult } from '../../app/feature';
import { paths } from '../../app/paths';
import { openDb } from '../../data/open';
import { matchTitle, wordsOf } from '../search/words';
import { byDue, kindLabel } from './tasks';

/** Open tasks by name, for the Ask bar. */
export async function find(query: string, { paperId }: AskContext, signal: AbortSignal): Promise<AskResult[]> {
  const typed = wordsOf(query);
  if (!typed.length) return [];
  const db = openDb();
  const [tasks, papers] = await Promise.all([db.tasks.list(), db.papers.list()]);
  if (signal.aborted) return [];
  const paperOf = new Map(papers.filter((p) => !p.archivedAt).map((p) => [p.id, p]));
  return tasks
    .filter((t) => !t.doneAt && (!t.paperId || paperOf.has(t.paperId)) && matchTitle(typed, t.title))
    .sort((a, b) => Number(b.paperId === paperId) - Number(a.paperId === paperId) || byDue(a, b))
    .slice(0, 3)
    .map((t) => ({ id: t.id, title: t.title, detail: [t.paperId && paperOf.get(t.paperId)?.name, `${kindLabel(t.kind)} in Plan`].filter(Boolean).join(', '), to: paths.task(t.id) }));
}
