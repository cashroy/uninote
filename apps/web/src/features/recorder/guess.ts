import { type ClassRecord, currentTerm, type Database, deviceZone, instantOf, isZone, type ItemKind, listPapers, localDate, readSettings, type Term, termMoment, zonedParts } from '@uninote/core';
import { lastPaper } from '../papers/last';
import { classesOn } from '../plan/timetable';
import type { Place } from './service';

const EARLY = 15 * 60_000;
const NAMES = { lecture: 'Lecture', lab: 'Lab', tutorial: 'Tutorial', workshop: 'Workshop', other: 'Class' } as const;

/**
 * Where a recording that starts now belongs: the paper that is open, else the class that is on now or about to
 * start, else the paper opened last. Null when there are no papers yet.
 */
export async function guessPlace(db: Database, openPaper: string | null, now = Date.now()): Promise<Place | null> {
  const [papers, terms, found] = await Promise.all([listPapers(db), db.terms.list(), classesNow(db, now)]);
  const on = found.filter((c) => papers.some((p) => p.id === c.paperId));
  const paper = papers.find((p) => p.id === openPaper)
    // The one that starts last, when one runs into the next.
    ?? papers.find((p) => p.id === on.at(-1)?.paperId) ?? papers.find((p) => p.id === lastPaper()) ?? papers[0];
  if (!paper) return null;
  const slot = on.filter((c) => c.paperId === paper.id).at(-1);
  return { paperId: paper.id, kind: slot?.kind ?? 'lecture', week: weekOf(terms, paper.termId, localDate(new Date(now))), title: `${NAMES[slot?.kind ?? 'lecture']} ${new Date(now).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` };
}

/** The classes that are on, or start in the next few minutes. */
async function classesNow(db: Database, now: number): Promise<ClassRecord[]> {
  const [terms, classes, settings] = await Promise.all([db.terms.list(), db.classes.list(), readSettings(db)]);
  const zone = isZone(settings.timeZone) ? settings.timeZone : deviceZone();
  const { date } = zonedParts(now, zone);
  return classesOn(classes, date, terms, currentTerm(terms, date)).filter((c) => instantOf(date, c.startTime, zone) - EARLY <= now && instantOf(date, c.endTime, zone) > now);
}

/** What a note that is started now is from: the class of that paper that is on, or nothing in particular. */
export async function noteKind(db: Database, paperId: string, now = Date.now()): Promise<ItemKind> {
  const kind = (await classesNow(db, now)).filter((c) => c.paperId === paperId).at(-1)?.kind;
  return !kind || kind === 'other' ? 'note' : kind;
}

export function weekOf(terms: readonly Term[], termId: string | null | undefined, date: string): number | null {
  const term = terms.find((t) => t.id === termId) ?? currentTerm(terms, date);
  return term ? termMoment(term, date).week : null;
}
