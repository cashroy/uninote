import {
  addDays, addPaper, currentTerm, type Database, type DateString, deletePaper, localDate, startOfWeek, type Term, termMoment, weekStart, type Writer,
} from '@uninote/core';
import type { Shared, SharedDeck, SharedNote, SharedPaper } from '@uninote/core/share';
import { paths } from '../../app/paths';
import { addItem, deleteItems } from '../papers/items';
import { keepZone } from '../plan/clock';
import { guessWord } from '../welcome/guess';

/** Where it was put, and how to take it out again. */
export interface Added {
  to: string;
  undo: () => Promise<unknown>;
}

/** Someone who came by a link has not been through the welcome page, and has just shown what they are here for. */
async function welcome(tx: Writer) {
  if ((await tx.settings.get('welcomed'))?.value) return;
  await tx.settings.put('welcomed', { value: true });
  if (!(await tx.settings.get('paperWord'))) await tx.settings.put('paperWord', { value: guessWord(navigator.language) });
}

/** Adds a copy to this library, with ids of its own. `copy` must have been through `cleanCopy`. */
export async function takeItem(db: Database, copy: SharedNote | SharedDeck, into: { paperId: string } | { newPaper: string }): Promise<Added> {
  const { itemId, made } = await db.write(async (tx) => {
    await welcome(tx);
    const made = 'newPaper' in into ? await addPaper(tx, { name: into.newPaper }) : null;
    const paper = made ?? (await tx.papers.get((into as { paperId: string }).paperId));
    if (!paper) throw new Error('That paper is gone');
    const terms = await tx.terms.list();
    const term = terms.find((t) => t.id === paper.termId) ?? currentTerm(terms, localDate());
    const place = { paperId: paper.id, title: copy.title, week: term ? termMoment(term, localDate()).week : null };
    if (copy.kind === 'note') {
      const note = await tx.notes.create({ title: copy.title, body: copy.body, paperId: paper.id });
      return { itemId: (await addItem(tx, { ...place, type: 'note', kind: 'note', noteId: note.id })).id, made };
    }
    const deck = await tx.decks.create({ paperId: paper.id, title: copy.title, sources: [] });
    for (const [position, card] of copy.cards.entries()) await tx.cards.create({ deckId: deck.id, position, front: card.front, back: card.back });
    return { itemId: (await addItem(tx, { ...place, type: 'deck', deckId: deck.id })).id, made };
  });
  return { to: paths.item({ id: itemId }), undo: () => (made ? deletePaper(db, made.id) : deleteItems(db, [itemId])) };
}

const lastDay = (term: Pick<Term, 'startDate' | 'weekCount' | 'breaks'>) => addDays(weekStart(term, term.weekCount) ?? term.startDate, 6);

/**
 * The student's own term when it runs at the same time, since they set its weeks up for their university. Otherwise a new
 * one, so that week numbers are right.
 */
async function termFor(tx: Writer, shared: NonNullable<SharedPaper['term']>): Promise<{ term: Term; isNew: boolean }> {
  const open = (await tx.terms.list()).filter((t) => !t.archivedAt);
  const [from, to] = [startOfWeek(shared.startDate), lastDay(shared)];
  const term = open.find((t) => startOfWeek(t.startDate) === from) ?? open.find((t) => startOfWeek(t.startDate) <= to && lastDay(t) >= from);
  return term ? { term, isNew: false } : { term: await tx.terms.create(shared), isNew: true };
}

export async function takePaper(db: Database, copy: SharedPaper): Promise<Added> {
  if (copy.classes.length || copy.work.some((w) => w.dueTime)) await keepZone(db);
  const { id, newTerm } = await db.write(async (tx) => {
    await welcome(tx);
    const found = copy.term ? await termFor(tx, copy.term) : null;
    const paper = await addPaper(tx, { name: copy.title, title: copy.about, colour: copy.colour, ...(found ? { termId: found.term.id } : {}) });
    const term = found?.term ?? (paper.termId ? await tx.terms.get(paper.termId) : undefined);
    const weekOf = (date: DateString) => (term ? termMoment(term, date).week : null);
    for (const [position, w] of copy.work.entries()) {
      const { title, dueDate, dueTime } = w;
      const task = w.kind && (await tx.tasks.create({ paperId: paper.id, kind: w.kind, title, dueDate, dueTime: dueDate ? dueTime : null, week: dueDate ? weekOf(dueDate) : null }));
      if (w.weight !== null) await tx.assessments.create({ paperId: paper.id, title, weight: w.weight, taskId: task ? task.id : null, position });
    }
    for (const c of copy.classes) {
      // Week 3 of theirs can be week 2 of ours.
      const weeks = c.weeks && copy.term && found && !found.isNew
        ? c.weeks.flatMap((n) => {
          const monday = weekStart(copy.term!, n);
          return (monday && weekOf(monday)) || [];
        })
        : c.weeks;
      await tx.classes.create({ ...c, weeks: c.weeks?.length && !weeks?.length ? null : weeks, paperId: paper.id, termId: term?.id ?? null });
    }
    return { id: paper.id, newTerm: found?.isNew ? found.term.id : null };
  });
  return {
    to: paths.paper(id),
    undo: async () => {
      await deletePaper(db, id);
      if (newTerm && !(await db.papers.list({ where: { termId: newTerm } })).length) await db.terms.remove(newTerm);
    },
  };
}

/** `3 cards`, for saying what a copy is before anything else. */
export function describe(copy: Shared): string {
  if (copy.kind === 'note') return 'Note';
  if (copy.kind === 'deck') return `Flashcards, ${copy.cards.length} ${copy.cards.length === 1 ? 'card' : 'cards'}`;
  return 'Setup';
}
