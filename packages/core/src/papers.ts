import type { Database, Reader, Writer } from './db';
import { currentTerm, localDate } from './dates';
import { type Item, type Paper, PAPER_COLOURS, type PaperColour, type TableName } from './schema';

const byPosition = (a: Paper, b: Paper) => a.position - b.position || a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1);

/** Papers in the row along the top, in the student's order. */
export async function listPapers(db: Reader): Promise<Paper[]> {
  return (await db.papers.list()).filter((p) => !p.archivedAt).sort(byPosition);
}

export async function listArchivedPapers(db: Reader): Promise<Paper[]> {
  return (await db.papers.list()).filter((p) => p.archivedAt).sort((a, b) => b.archivedAt! - a.archivedAt!);
}

/** The colour least used so far, so papers look different without anyone choosing. */
export function suggestColour(papers: readonly Pick<Paper, 'colour'>[]): PaperColour {
  const uses = (c: PaperColour) => papers.filter((p) => p.colour === c).length;
  return PAPER_COLOURS.reduce((best, c) => (uses(c) < uses(best) ? c : best));
}

export async function addPaper(
  tx: Writer,
  input: { name: string; title?: string; colour?: PaperColour; termId?: string | null },
): Promise<Paper> {
  const name = input.name.trim();
  if (!name) throw new Error('A paper needs a name');
  const open = await listPapers(tx);
  const termId = input.termId === undefined ? (currentTerm(await tx.terms.list(), localDate())?.id ?? null) : input.termId;
  return tx.papers.create({
    name,
    title: input.title?.trim() ?? '',
    colour: input.colour ?? suggestColour(open),
    position: (open[open.length - 1]?.position ?? -1) + 1,
    termId,
  });
}

/** Save a new order for the row. Papers left out keep their place after the ones given. */
export async function reorderPapers(db: Database, ids: readonly string[]): Promise<void> {
  await db.write(async (tx) => {
    const all = await listPapers(tx);
    const wanted = ids.flatMap((id) => all.find((p) => p.id === id) ?? []);
    const rest = all.filter((p) => !ids.includes(p.id));
    for (const [position, paper] of [...wanted, ...rest].entries()) await tx.papers.update(paper.id, { position });
  });
}

export async function archivePaper(db: Database, id: string): Promise<void> {
  await db.papers.update(id, { archivedAt: Date.now() });
}

export async function unarchivePaper(db: Database, id: string): Promise<void> {
  await db.write(async (tx) => {
    const open = await listPapers(tx);
    await tx.papers.update(id, { archivedAt: null, position: (open[open.length - 1]?.position ?? -1) + 1 });
  });
}

/** What a delete removed, so that exactly that can be brought back. */
export type Receipt = { table: TableName; id: string }[];

/** Delete a paper and everything in it. Undo with `undoDelete(db, receipt)`. */
export async function deletePaper(db: Database, id: string): Promise<Receipt> {
  return db.write(async (tx) => {
    const receipt: Receipt = [];
    const remove = async (table: TableName, recordId: string) => {
      await tx[table].remove(recordId);
      receipt.push({ table, id: recordId });
    };
    for (const deck of await tx.decks.list({ where: { paperId: id } })) {
      for (const card of await tx.cards.list({ where: { deckId: deck.id } })) await remove('cards', card.id);
      for (const review of await tx.reviews.list({ where: { deckId: deck.id } })) await remove('reviews', review.id);
    }
    const inPaper = [
      'items', 'notes', 'summaries', 'tasks', 'events', 'classes', 'assessments', 'decks', 'quizzes', 'attempts', 'recordings',
      'focusSessions', 'notebooks',
    ] as const;
    for (const table of inPaper) {
      for (const record of await tx[table].list({ where: { paperId: id } })) await remove(table, record.id);
    }
    await remove('papers', id);
    return receipt;
  });
}

export async function undoDelete(db: Database, receipt: Receipt): Promise<void> {
  await db.write(async (tx) => {
    for (const { table, id } of receipt) await tx[table].restore(id);
  });
}

export interface WeekSection {
  /** Null for things not tied to a week. */
  week: number | null;
  items: Item[];
}

/**
 * A paper's items by week. The current week comes first, then newest to oldest, then things with no
 * week. Weeks with nothing in them are left out, except the current one.
 */
export function groupByWeek(items: readonly Item[], currentWeek: number | null): WeekSection[] {
  const weeks = new Map<number | null, Item[]>();
  if (currentWeek !== null) weeks.set(currentWeek, []);
  for (const item of items) weeks.set(item.week, [...(weeks.get(item.week) ?? []), item]);
  const rank = (w: number | null) => (w === null ? -Infinity : w === currentWeek ? Infinity : w);
  return [...weeks]
    .map(([week, list]) => ({
      week,
      items: list.sort((a, b) => a.position - b.position || a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1)),
    }))
    .sort((a, b) => (rank(b.week) > rank(a.week) ? 1 : -1));
}
