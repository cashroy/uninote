import type { Item, Paper, Reader } from '@uninote/core';
import type { Shared, SharedClass, SharedWork } from '@uninote/core/share';
import { readShared } from '@uninote/core/share';
import { cleanMarkdown, type LeftOut } from './clean';

/** What would be shared, exactly as others will get it, and what was left out of it. */
export interface Gathered {
  copy: Shared | null;
  left: LeftOut;
}

const short = (text: string) => text.slice(0, 200);

/**
 * Cleaned before it is checked, so that links and pictures are counted. The check runs on the server too, so what the
 * student looks at here is what arrives.
 */
export async function gatherItem(db: Reader, item: Item): Promise<Gathered> {
  const left: LeftOut = { pictures: 0, links: 0 };
  const title = short(item.title);
  if (item.noteId) {
    const note = await db.notes.get(item.noteId);
    return { copy: readShared({ kind: 'note', title, body: cleanMarkdown(note?.body ?? '', left) }), left };
  }
  const deckId = item.deckId ?? '';
  const cards = (await db.cards.list({ where: { deckId } })).sort((a, b) => a.position - b.position || a.createdAt - b.createdAt);
  return { copy: readShared({ kind: 'deck', title, cards: cards.map((c) => ({ front: cleanMarkdown(c.front, left), back: cleanMarkdown(c.back, left) })) }), left };
}

/** The setup of a paper: its name, weeks, what counts toward the grade and when it is due. Never a mark, a note or a to-do. */
export async function gatherPaper(db: Reader, paper: Paper, include: { work: boolean; classes: boolean }): Promise<Gathered> {
  const where = { paperId: paper.id };
  const [term, tasks, assessments, classes] = await Promise.all([
    paper.termId ? db.terms.get(paper.termId) : undefined, db.tasks.list({ where }), db.assessments.list({ where }), db.classes.list({ where }),
  ]);
  const work: (SharedWork & { order: number })[] = [];
  const used = new Set<string>();
  const kindOf = (kind: string) => kind as SharedWork['kind'];
  for (const a of assessments.sort((x, y) => x.position - y.position || x.createdAt - y.createdAt)) {
    const task = tasks.find((t) => t.id === a.taskId && t.kind !== 'todo');
    if (task) used.add(task.id);
    work.push({ title: short(a.title), kind: task ? kindOf(task.kind) : null, weight: Math.min(100, Math.max(0, a.weight)), dueDate: task?.dueDate ?? null, dueTime: task?.dueTime ?? null, order: work.length });
  }
  for (const t of tasks) if (t.kind !== 'todo' && !used.has(t.id)) work.push({ title: short(t.title), kind: kindOf(t.kind), weight: null, dueDate: t.dueDate, dueTime: t.dueTime, order: 1000 });
  work.sort((a, b) => a.order - b.order || (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9'));
  const slots: SharedClass[] = classes.sort((a, b) => a.weekday - b.weekday || a.startTime.localeCompare(b.startTime));
  return {
    copy: readShared({
      kind: 'paper', title: short(paper.name), about: short(paper.title), colour: paper.colour,
      term: term ? { name: short(term.name), startDate: term.startDate, weekCount: term.weekCount, breaks: term.breaks.map((b) => ({ ...b, label: short(b.label) })) } : null,
      work: include.work ? work.filter((w) => w.title.trim()) : [],
      classes: include.classes ? slots.map((c) => ({ ...c, title: short(c.title), location: short(c.location) })) : [],
    }),
    left: { pictures: 0, links: 0 },
  };
}
