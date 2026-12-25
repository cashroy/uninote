import { type DateString, type DesktopV1Library, isDateString, type TimeString } from '@uninote/core';

/**
 * What version 1 kept, checked and tidied. Its library.json was written by many versions, edited by hand by some, and
 * restored from backups by others, so nothing about it is taken for granted: anything missing becomes empty, and
 * anything that makes no sense is left out and listed. The formats come from `legacy/electron/lib/library.js`.
 */

export interface V1Summary {
  id: string;
  label: string;
  place: string | null;
  name: string;
}
export interface V1Doc {
  id: string;
  paperId: string;
  category: string;
  name: string;
  /** Where the file is, from `library/` on. */
  place: string | null;
  isNote: boolean;
  week: number | null;
  dueDate: DateString | null;
  /** Epoch milliseconds, or 0. */
  addedAt: number;
  summaries: V1Summary[];
}
export interface V1Paper {
  id: string;
  code: string;
  name: string;
  semesterId: string;
  /** Its folder. */
  place: string;
}
export interface V1Semester {
  id: string;
  /** `Semester A 2026` */
  name: string;
  year: string;
  papers: V1Paper[];
}
export interface V1Card {
  reps: number;
  interval: number;
  ease: number;
  due: number;
}
export interface V1Library {
  semesters: V1Semester[];
  papers: Map<string, V1Paper>;
  docs: V1Doc[];
  /** Words written beside a document. */
  docNotes: Map<string, string>;
  /** By summary, then by the place of the card in it. */
  cards: Map<string, Map<number, V1Card>>;
  sheets: { id: string; paperId: string; title: string; place: string | null }[];
  tests: { id: string; semesterId: string; paperId: string | null; name: string; docIds: string[]; pastPaperId: string | null; dueDate: DateString | null; material: string | null }[];
  assignments: { id: string; semesterId: string; paperId: string | null; name: string; dueDate: DateString | null; exam: boolean }[];
  todos: { id: string; text: string; done: boolean; dueDate: DateString | null; at: number }[];
  events: { id: string; title: string; date: DateString; endDate: DateString; note: string }[];
  classes: { id: string; day: number; start: TimeString; end: TimeString; title: string; location: string; type: string }[];
  termStart: DateString | null;
  termEnd: DateString | null;
  breaks: { start: DateString; end: DateString; label: string }[];
  /** Entries that could not be understood, by name. */
  odd: string[];
}

type Raw = Record<string, unknown>;
const list = (value: unknown): Raw[] => (Array.isArray(value) ? value.filter((v): v is Raw => !!v && typeof v === 'object' && !Array.isArray(v)) : []);
const map = (value: unknown): [string, unknown][] => (value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value) : []);
const text = (value: unknown, fallback = ''): string => (typeof value === 'string' ? value.trim() || fallback : typeof value === 'number' ? String(value) : fallback);
const idOf = (value: unknown): string => (typeof value === 'string' || typeof value === 'number' ? String(value) : '');
/** Dates were `2026-03-20`, and in some versions a whole moment. */
export const day = (value: unknown): DateString | null => {
  const date = typeof value === 'string' ? value.slice(0, 10) : '';
  return isDateString(date) ? date : null;
};
const time = (value: unknown): TimeString | null => {
  const found = /^(\d{1,2})[:.](\d{2})\s*([ap]m)?/i.exec(text(value));
  if (!found) return null;
  let hour = Number(found[1]);
  if (found[3]) hour = (hour % 12) + (/p/i.test(found[3]) ? 12 : 0);
  return hour < 24 && Number(found[2]) < 60 ? `${String(hour).padStart(2, '0')}:${found[2]}` : null;
};
const moment = (value: unknown): number => {
  const at = typeof value === 'number' ? value : Date.parse(text(value));
  return Number.isFinite(at) && at > 0 ? at : 0;
};
const place = (value: unknown): string | null => (typeof value === 'string' && value.startsWith('library/') ? value : null);
/** The name version 1 gave folders. */
const folderName = (name: string) => name.replace(/[<>:"/\\|?*]/g, '-').trim() || 'untitled';

export function readV1({ library }: Pick<DesktopV1Library, 'library'>): V1Library {
  const raw = (library ?? {}) as Raw;
  const odd: string[] = [];
  const semesters: V1Semester[] = [];
  const papers = new Map<string, V1Paper>();
  for (const year of list(raw.years)) {
    for (const semester of list(year.semesters)) {
      const [yearName, name] = [text(year.name), text(semester.name, 'Semester')];
      const made: V1Semester = { id: idOf(semester.id) || `${yearName}/${name}`, name: name.includes(yearName) ? name : `${name} ${yearName}`, year: yearName, papers: [] };
      for (const paper of list(semester.papers)) {
        const id = idOf(paper.id);
        const code = text(paper.code) || text(paper.name);
        if (!id || !code || papers.has(id)) {
          odd.push(code || 'A paper with no name');
          continue;
        }
        const one = { id, code, name: text(paper.name) === code ? '' : text(paper.name), semesterId: made.id, place: ['library', ...[yearName, name, text(paper.code)].map(folderName)].join('/') };
        papers.set(id, one);
        made.papers.push(one);
      }
      semesters.push(made);
    }
  }

  const docs: V1Doc[] = [];
  const seen = new Set<string>();
  for (const doc of list(raw.docs)) {
    const id = idOf(doc.id);
    const at = place(doc.absPath);
    const name = text(doc.fileName) || at?.split('/').at(-1) || '';
    if (!id || !name || !papers.has(idOf(doc.paperId)) || seen.has(id)) {
      odd.push(name || 'A document with no name');
      continue;
    }
    seen.add(id);
    const week = Number(doc.week);
    docs.push({
      id, name, place: at, paperId: idOf(doc.paperId), category: text(doc.category, 'Other'), isNote: doc.isNote === true, dueDate: day(doc.dueDate), addedAt: moment(doc.uploadedAt),
      week: doc.week !== null && Number.isInteger(week) && week >= 1 && week <= 60 ? week : null,
      summaries: list(doc.summaries).flatMap((s) => {
        const where = place(s.absPath);
        return idOf(s.id) ? [{ id: idOf(s.id), label: text(s.mode, 'Summary'), place: where, name: text(s.fileName) || (where?.split('/').at(-1) ?? 'Summary') }] : [];
      }),
    });
  }

  const paperOr = (value: unknown) => (papers.has(idOf(value)) ? idOf(value) : null);
  const timetable = (raw.timetable && typeof raw.timetable === 'object' ? raw.timetable : {}) as Raw;
  const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  return {
    semesters, papers, docs, odd,
    docNotes: new Map(map(raw.docNotes).flatMap(([id, words]) => (typeof words === 'string' && words.trim() ? [[id, words] as const] : []))),
    cards: new Map(map(raw.flashcards).map(([id, deck]) => [id, new Map(map((deck as Raw | null)?.cards).flatMap(([at, card]) => {
      const { reps, intervalDays, ease, due } = (card ?? {}) as Raw;
      const one = { reps: Number(reps), interval: Number(intervalDays), ease: Number(ease), due: moment(due) };
      return Number.isInteger(Number(at)) && [one.reps, one.interval, one.ease].every(Number.isFinite) ? [[Number(at), one] as const] : [];
    }))])),
    sheets: list(raw.formulaSheets).flatMap((s) => {
      const paperId = paperOr(s.paperId);
      const title = text(s.title, 'Formula sheet');
      if (paperId && idOf(s.id)) return [{ id: idOf(s.id), paperId, title, place: place(s.absPath) }];
      odd.push(title);
      return [];
    }),
    tests: list(raw.tests).flatMap((t) => (idOf(t.id) ? [{
      id: idOf(t.id), semesterId: idOf(t.semesterId), paperId: paperOr(t.paperId), name: text(t.name, 'Test'), dueDate: day(t.dueDate), material: place(t.materialPath),
      docIds: Array.isArray(t.docIds) ? t.docIds.map(idOf).filter(Boolean) : [], pastPaperId: idOf(t.pastPaperDocId) || null,
    }] : [])),
    assignments: list(raw.assignments).flatMap((a) => (idOf(a.id) ? [{
      id: idOf(a.id), semesterId: idOf(a.semesterId), paperId: paperOr(a.paperId), name: text(a.name, 'Assignment'), dueDate: day(a.dueDate), exam: a.kind === 'exam',
    }] : [])),
    todos: list(raw.todos).flatMap((t) => (idOf(t.id) && text(t.text) ? [{ id: idOf(t.id), text: text(t.text), done: t.done === true, dueDate: day(t.dueDate), at: moment(t.createdAt) }] : [])),
    events: list(raw.events).flatMap((e) => {
      const date = day(e.date);
      const title = text(e.title, 'Event');
      const end = day(e.endDate);
      if (idOf(e.id) && date) return [{ id: idOf(e.id), title, date, endDate: end && end > date ? end : date, note: text(e.note) }];
      odd.push(title);
      return [];
    }),
    classes: list(timetable.entries).flatMap((e, i) => {
      const title = text(e.title, 'Class');
      const [start, end] = [time(e.start), time(e.end)];
      const byName = DAYS.indexOf(text(e.day).slice(0, 3).toLowerCase());
      const index = Number.isInteger(e.dayIndex) ? Number(e.dayIndex) : byName;
      if (!start || index < 0 || index > 6) {
        odd.push(`${title}, in the timetable`);
        return [];
      }
      // Some had no end. An hour is what nearly all classes take.
      const hour = Number(start.slice(0, 2));
      const until = end && end > start ? end : hour < 23 ? `${String(hour + 1).padStart(2, '0')}${start.slice(2)}` : '23:59';
      return [{ id: idOf(e.id) || `slot-${i}`, day: index + 1, start, end: until, title, location: text(e.location), type: text(e.type) }];
    }),
    termStart: day(timetable.termStart),
    termEnd: day(timetable.termEnd),
    breaks: list(timetable.breaks).flatMap((b) => {
      const start = day(b.start);
      const end = day(b.end) ?? start;
      return start && end && end >= start ? [{ start, end, label: text(b.label, 'Break') }] : [];
    }),
  };
}

/** Pairs out of a flashcard summary. The place of each in this list is what version 1 kept its schedule by. */
export function readV1Cards(markdown: string): { front: string; back: string }[] {
  const out: { front: string; back: string }[] = [];
  for (const m of markdown.matchAll(/\*\*Q:?\*\*:?([\s\S]*?)\*\*A:?\*\*:?([\s\S]*?)(?=\*\*Q:?\*\*|$)/gi)) {
    const [front, answer] = [m[1]!.trim(), m[2]!.trim().replace(/^[-–—\s]+$/, '')];
    // The number or bullet of the next card is caught at the end of this one.
    const back = answer.replace(/\n+\s*(?:[-*]|\d+[.)]|-{3,})\s*$/, '').trim();
    if (front && answer) out.push({ front, back: back || answer });
  }
  return out;
}
