import { currentTerm, type Database, type DateString, termStartFrom } from '@uninote/core';

/** Records "it is week N" by working out when week 1 was. Changes the current term, or makes the first one. */
export const setCurrentWeek = (db: Database, today: DateString, week: number) =>
  setTerm(db, today, { startDate: termStartFrom(today, week) });

export async function setTerm(db: Database, today: DateString, patch: { startDate?: DateString; weekCount?: number }) {
  await db.write(async (tx) => {
    const term = currentTerm(await tx.terms.list(), today);
    if (term) {
      await tx.terms.update(term.id, patch);
      return;
    }
    const made = await tx.terms.create({ startDate: today, ...patch });
    for (const paper of await tx.papers.list({ where: { termId: null } })) {
      if (!paper.archivedAt) await tx.papers.update(paper.id, { termId: made.id });
    }
  });
}
