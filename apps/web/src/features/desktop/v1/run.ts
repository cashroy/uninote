import {
  addDays, type Break, type Card, currentTerm, type Database, type DateString, daysBetween, type DesktopFile, type DesktopV1Library, type FileStore, type Item, type ItemKind,
  listPapers, localDate, type NewRecord, startOfWeek, suggestColour, type TableName, type Term, weekday, type Writer,
} from '@uninote/core';
import { sourceList } from '../../ask/clean';
import { guessFromName, titleFrom } from '../../papers/guess';
import { addItem } from '../../papers/items';
import { keepZone } from '../../plan/clock';
import { formatOf } from '../../viewer/format';
import { typeOf } from '../files';
import { readV1, readV1Cards, type V1Card, type V1Doc, type V1Library, type V1Paper, type V1Summary } from './read';

/**
 * Brings a version 1 library over.
 *
 * Every record gets an id worked out from its version 1 id, and nothing is written that is already there. So it can be
 * stopped anywhere and started again, or run twice, without making a second copy of anything, and something the
 * student has deleted since does not come back. Each document lands whole, in one write.
 */

export interface Choices {
  /** The semester they are in now. The others are archived. Null archives all of them. */
  current: string | null;
  /** When its first week of classes started. Without it there are no week numbers until they set them. */
  start: DateString | null;
}

export interface Counts {
  papers: number;
  files: number;
  notes: number;
  summaries: number;
  decks: number;
  dates: number;
  todos: number;
  classes: number;
  bytes: number;
}

export interface Problem {
  /** The name of the thing. */
  what: string;
  /** Where it was, when that helps to find it. */
  where: string;
  why: string;
}

export interface Report {
  added: Counts;
  /** Things that came over an earlier time, or that the student deleted since. */
  already: number;
  problems: Problem[];
  /** The first current paper, to open at the end. */
  open: string | null;
}

const none = (): Counts => ({ papers: 0, files: 0, notes: 0, summaries: 0, decks: 0, dates: 0, todos: 0, classes: 0, bytes: 0 });
const isCards = (summary: Pick<V1Summary, 'label'>) => /flash ?cards?/i.test(summary.label);
const MAX_FILE = 1.5e9;
export const V1_AREA = 'v1-import';

export interface Preview {
  counts: Counts;
  semesters: { id: string; name: string; papers: string[] }[];
  suggested: Choices;
  problems: Problem[];
}

/** What there is, before anything is changed. */
export function preview(found: DesktopV1Library, today: DateString = localDate()): Preview {
  const v1 = readV1(found);
  const counts = none();
  counts.papers = v1.papers.size;
  counts.files = v1.docs.filter((d) => !d.isNote).length;
  counts.notes = v1.docs.length - counts.files + v1.docNotes.size + [...v1.papers.values()].filter((p) => found.files[`${p.place}/_Scratchpad.md`]?.size).length;
  const summaries = v1.docs.flatMap((d) => d.summaries);
  counts.decks = summaries.filter(isCards).length;
  counts.summaries = summaries.length - counts.decks + v1.sheets.length + v1.tests.filter((t) => t.material).length;
  counts.dates = v1.tests.length + v1.assignments.length + v1.docs.filter((d) => d.dueDate).length + v1.events.length;
  counts.todos = v1.todos.length;
  counts.classes = v1.classes.length;
  counts.bytes = v1.docs.reduce((n, d) => n + ((d.place && found.files[d.place]?.size) || 0), 0);
  const semesters = v1.semesters.filter((s) => s.papers.length).map((s) => ({ id: s.id, name: s.name, papers: s.papers.map((p) => p.code) }));
  // A term that ended a while ago is not the one they are in.
  const start = v1.termStart && daysBetween(v1.termStart, today) < 300 ? v1.termStart : null;
  return { counts, semesters, suggested: { current: semesters.at(-1)?.id ?? null, start }, problems: missing(v1, found) };
}

/** What cannot come over whatever happens, because it is not there. */
function missing(v1: V1Library, found: DesktopV1Library): Problem[] {
  const used = new Set<string>();
  const problems: Problem[] = v1.odd.map((what) => ({ what, where: '', why: 'Version 1 had it without enough details to place it' }));
  const need = (what: string, place: string | null, where: string) => {
    if (place) used.add(place);
    if (place && found.files[place]) return;
    problems.push({ what, where, why: found.unreadable.includes(place ?? '') ? 'This computer would not let UniNote read it' : 'The file is missing from the version 1 folder' });
  };
  const codeOf = (paperId: string | null) => (paperId ? (v1.papers.get(paperId)?.code ?? '') : '');
  for (const doc of v1.docs) {
    need(doc.name, doc.place, codeOf(doc.paperId));
    for (const s of doc.summaries) need(`${s.label} for ${doc.name}`, s.place, codeOf(doc.paperId));
  }
  for (const sheet of v1.sheets) need(sheet.title, sheet.place, codeOf(sheet.paperId));
  for (const test of v1.tests) if (test.material) need(`Study material for ${test.name}`, test.material, codeOf(test.paperId));
  for (const place of Object.keys(found.files)) {
    if (used.has(place) || place.endsWith('/_Scratchpad.md')) continue;
    problems.push({ what: place.split('/').at(-1)!, where: place.split('/').slice(1, -1).join(', '), why: 'It is in the version 1 folder, but version 1 did not list it' });
  }
  for (const place of found.unreadable) if (!used.has(place)) problems.push({ what: place.split('/').at(-1)!, where: '', why: 'This computer would not let UniNote read it' });
  return problems;
}

const KINDS: Record<string, ItemKind> = {
  workshops: 'tutorial', tutorials: 'tutorial', assignments: 'assignment', labs: 'lab', readings: 'reading', 'past papers': 'past-paper',
};
export function kindOf(doc: Pick<V1Doc, 'category' | 'name'>): ItemKind {
  const known = KINDS[doc.category.toLowerCase()];
  if (known) return known;
  const mime = typeOf(doc.name);
  const guess = guessFromName({ name: doc.name, mime }).kind;
  if (doc.category.toLowerCase() !== 'lecture notes') return guess;
  return ['pdf', 'slides'].includes(formatOf({ name: doc.name, mime })) ? 'slides' : guess === 'other' ? 'lecture' : guess;
}

/** Version 1 counted days between answers and how easy a card was. Close enough to carry on from, not exact. */
export function scheduleFrom(card: V1Card | undefined): Partial<NewRecord<'cards'>> {
  // Forgotten the last time, or never tried: start it again.
  if (!card || card.reps < 1 || !card.due) return {};
  const days = Math.min(365, Math.max(1, Math.round(card.interval)));
  return {
    state: 'review', stability: days, difficulty: Math.round(Math.min(10, Math.max(1, 5 + (2.5 - card.ease) * 4)) * 100) / 100, reps: Math.round(card.reps), lapses: 0,
    dueAt: card.due, lastReviewedAt: card.due - days * 86_400_000, learningStep: 0, lastRating: 3 as Card['lastRating'],
  };
}

const midnight = (date: DateString) => new Date(`${date}T00:00:00`).getTime();
const plainName = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** Weeks of classes between two days, without the breaks. Null when that is not a believable number. */
function weeksIn(start: DateString, end: DateString | null, breaks: readonly Break[]): number | null {
  if (!end || end <= start) return null;
  const weeks = Math.floor(daysBetween(startOfWeek(start), startOfWeek(end)) / 7) + 1 - breaks.reduce((n, b) => n + b.weeks, 0);
  return weeks >= 1 && weeks <= 52 ? weeks : null;
}
/** The whole weeks of classes in a break. Null when there are none, such as for one long weekend. */
export function wholeWeeks({ start, end, label }: V1Library['breaks'][number]): Break | null {
  const first = weekday(start) === 1 ? start : addDays(startOfWeek(start), 7);
  if (end < addDays(first, 4)) return null;
  const weeks = Math.floor((daysBetween(first, end) + 3) / 7);
  return weeks ? { label, startDate: first, weeks } : null;
}

export interface Running {
  /** Reads a file from the version 1 folder. Null when it cannot be read. */
  load: (file: DesktopFile) => Promise<File | null>;
  onProgress?: (done: number, total: number, name: string) => void;
  signal?: AbortSignal;
  today?: DateString;
}

export async function importV1(db: Database, files: FileStore, found: DesktopV1Library, choices: Choices, { load, onProgress, signal, today = localDate() }: Running): Promise<Report> {
  const v1 = readV1(found);
  const report: Report = { added: none(), already: 0, problems: missing(v1, found), open: null };
  const { added } = report;
  const fail = (what: string, where: string, why: string) => void report.problems.push({ what, where, why });

  /** Null when it is there already, even if the student deleted it since. */
  const fresh = async <T extends TableName>(tx: Writer, table: T, id: string): Promise<boolean> => {
    if (!(await tx[table].get(id, { deleted: 'include' }))) return true;
    report.already++;
    return false;
  };
  const textAt = async (place: string | null): Promise<string | null> => {
    const file = place ? found.files[place] : undefined;
    const read = file && (await load(file));
    return read ? (await read.text()).replace(/^\ufeff/, '').replace(/\r\n?/g, '\n') : null;
  };

  // Papers first, all at once, so that everything after has somewhere to go.
  const joined = (await db.local.get<Record<string, string>>(V1_AREA, 'papers')) ?? {};
  const { papers, term } = await db.write((tx) => addPapers(tx, v1, choices, today, added, joined));
  await db.local.set(V1_AREA, 'papers', { ...joined, ...Object.fromEntries(papers) });
  report.open = v1.semesters.find((s) => s.id === choices.current)?.papers.map((p) => papers.get(p.id)).find((id) => id) ?? null;
  if (v1.classes.length || v1.assignments.length || v1.tests.length || v1.events.length) await keepZone(db);
  await db.write(async (tx) => {
    const { theme, dateFormat } = found.settings;
    // Only what they chose in version 1, and only where they have chosen nothing here.
    if (theme === 'dark' && !(await tx.settings.get('theme'))) await tx.settings.put('theme', { value: 'dark' });
    if (['dmy', 'mdy', 'ymd'].includes(dateFormat ?? '') && !(await tx.settings.get('dateFormat'))) await tx.settings.put('dateFormat', { value: dateFormat });
    if (!(await tx.settings.get('welcomed'))?.value) await tx.settings.put('welcomed', { value: true });
  });

  await db.write(async (tx) => {
    for (const todo of v1.todos) {
      const id = `v1-todo-${todo.id}`;
      if (!(await fresh(tx, 'tasks', id))) continue;
      await tx.tasks.create({ id, title: todo.text, kind: 'todo', dueDate: todo.dueDate, doneAt: todo.done ? todo.at || Date.now() : null, source: 'v1', externalId: todo.id });
      added.todos++;
    }
    const events = [
      ...v1.events.map((e) => ({ id: `v1-event-${e.id}`, title: e.title, startDate: e.date, endDate: e.endDate, details: e.note, externalId: e.id })),
      // Those that are whole weeks from the start are in the term already.
      ...(term?.made ? v1.breaks.filter((b) => !wholeWeeks(b) || [2, 3, 4, 5].includes(weekday(b.start))) : v1.breaks).map((b) => ({ id: `v1-break-${b.start}`, title: b.label, startDate: b.start, endDate: b.end, details: '', externalId: `break-${b.start}` })),
    ];
    for (const event of events) {
      if (!(await fresh(tx, 'events', event.id))) continue;
      await tx.events.create({ ...event, source: 'v1' });
      added.dates++;
    }
    const current = v1.semesters.find((s) => s.id === choices.current)?.papers ?? [];
    for (const slot of v1.classes) {
      const id = `v1-class-${slot.id}`;
      if (!(await fresh(tx, 'classes', id))) continue;
      const paper = current.find((p) => plainName(slot.title).includes(plainName(p.code))) ?? current.find((p) => p.name && plainName(slot.title).includes(plainName(p.name)));
      const said = `${slot.type} ${slot.title}`;
      const kind = /\blab|practical/i.test(said) ? 'lab' : /tut|seminar/i.test(said) ? 'tutorial' : /workshop/i.test(said) ? 'workshop' : /lec/i.test(said) ? 'lecture' : 'other';
      await tx.classes.create({
        id, kind, title: slot.title, weekday: slot.day, startTime: slot.start, endTime: slot.end, location: slot.location, termId: term?.id ?? null,
        paperId: (paper && papers.get(paper.id)) ?? null, source: 'v1', externalId: slot.id,
      });
      added.classes++;
    }
  });

  /** Where each document went. Tests, side notes and summaries point at it. */
  const items = new Map<string, Item>();
  const total = v1.docs.length + v1.sheets.length + v1.tests.length + v1.papers.size;
  let done = 0;
  const next = (name: string) => {
    signal?.throwIfAborted();
    onProgress?.(done++, total, name);
  };

  const addNote = async (tx: Writer, id: string, to: { paperId: string; title: string; body: string; week?: number | null; itemId?: string | null }) => {
    const { paperId, title, body, week = null, itemId = null } = to;
    await tx.notes.create({ id: `${id}-text`, title, body, paperId, itemId });
    return addItem(tx, { id, paperId, type: 'note', kind: 'note', title, week, noteId: `${id}-text` });
  };
  /** Something that AI wrote in version 1. Marked as that, with a link to what it came from. */
  const addMade = async (id: string, to: { paperId: string; title: string; body: string; week: number | null; kind: 'summary' | 'explainer' | 'formula-sheet'; from: Item[] }) => {
    const words = await keepPictures(files, to.body);
    const sources = to.from.length ? `\n\n## Sources\n\n${sourceList(to.from.map((i) => ({ itemId: i.id, page: null, label: i.title })))}` : '';
    await db.write(async (tx) => {
      if (!(await fresh(tx, 'items', id))) return;
      await addNote(tx, id, { paperId: to.paperId, title: to.title, body: `*Made with AI in version 1. Check it against the sources.*\n\n${words}${sources}`, week: to.week });
      await tx.summaries.create({ id: `${id}-made`, paperId: to.paperId, kind: to.kind, title: to.title, engine: 'v1', noteId: `${id}-text`, sources: to.from.map((i) => ({ itemId: i.id, page: null })) });
      added.summaries++;
    });
  };
  const have = async (id: string) => !!(await db.items.get(id, { deleted: 'include' }));

  for (const doc of v1.docs) {
    next(doc.name);
    const paperId = papers.get(doc.paperId);
    if (!paperId) {
      // They deleted the paper here since, and said so once already.
      report.already++;
      continue;
    }
    const where = v1.papers.get(doc.paperId)!.code;
    try {
      const item = await addDoc(doc, paperId, where);
      if (item) {
        items.set(doc.id, item);
        await addDueDate(doc, item);
      }
      await addWords(doc, paperId, item);
    } catch (error) {
      if (signal?.aborted || isFull(error)) throw error;
      console.warn(error);
      fail(doc.name, where, 'It could not be saved here');
    }
  }

  async function addDoc(doc: V1Doc, paperId: string, where: string): Promise<Item | null> {
    const id = `v1-doc-${doc.id}`;
    const before = await db.items.get(id, { deleted: 'include' });
    if (before) {
      report.already++;
      return before.deletedAt ? null : before;
    }
    const entry = doc.place ? found.files[doc.place] : undefined;
    // Listed as missing already.
    if (!entry) return null;
    const file = entry.size <= MAX_FILE ? await load(entry) : undefined;
    if (!file) {
      fail(doc.name, where, file === undefined ? 'It is too large to keep in UniNote' : 'The file could not be read');
      return null;
    }
    const kind = kindOf(doc);
    if (doc.isNote) {
      const body = await keepPictures(files, (await file.text()).replace(/^\ufeff/, '').replace(/\r\n?/g, '\n'));
      return db.write(async (tx) => {
        added.notes++;
        return addNote(tx, id, { paperId, title: doc.name.replace(/\.md$/i, ''), body, week: doc.week });
      });
    }
    if (!file.size) {
      fail(doc.name, where, 'The file is empty');
      return null;
    }
    const audio = formatOf({ name: doc.name, mime: file.type }) === 'audio' ? await (await import('../../recorder/import')).prepareAudio(file) : null;
    const { file: record } = await files.add(audio?.file ?? file, doc.name);
    const twin = (await db.items.list({ where: { fileId: record.id } })).find((i) => i.paperId === paperId);
    if (twin) {
      report.already++;
      return twin;
    }
    const title = titleFrom(doc.name, file.type);
    const item = await db.write(async (tx) => {
      if (!audio) return addItem(tx, { id, paperId, type: 'file', kind, title, week: doc.week, fileId: record.id });
      const recordingId = `${id}-sound`;
      await tx.recordings.create({ id: recordingId, paperId, title, fileId: record.id, recordedAt: doc.addedAt || entry.modifiedAt, durationSeconds: audio.seconds, transcriptState: 'none' });
      return addItem(tx, { id, paperId, type: 'recording', kind: 'lecture', title, week: doc.week, recordingId, fileId: record.id });
    });
    added.files++;
    added.bytes += file.size;
    return item;
  }

  async function addDueDate(doc: V1Doc, item: Item) {
    const { dueDate } = doc;
    if (!dueDate) return;
    const twin = v1.assignments.some((a) => a.dueDate === dueDate && (a.paperId === doc.paperId || !a.paperId) && plainName(a.name) === plainName(item.title));
    if (twin) return;
    await db.write(async (tx) => {
      const id = `v1-due-${doc.id}`;
      if (!(await fresh(tx, 'tasks', id))) return;
      await tx.tasks.create({ id, title: item.title, kind: 'assignment', paperId: item.paperId, dueDate, week: doc.week, doneAt: dueDate < today ? midnight(dueDate) : null, source: 'v1', externalId: doc.id });
      added.dates++;
    });
  }

  /** What was written beside a document, by the student and by AI. */
  async function addWords(doc: V1Doc, paperId: string, item: Item | null) {
    const about = item?.title ?? titleFrom(doc.name, typeOf(doc.name));
    const where = v1.papers.get(doc.paperId)!.code;
    const words = v1.docNotes.get(doc.id);
    if (words) {
      const body = await keepPictures(files, words);
      await db.write(async (tx) => {
        if (!(await fresh(tx, 'items', `v1-beside-${doc.id}`))) return;
        await addNote(tx, `v1-beside-${doc.id}`, { paperId, title: `Notes on ${about}`, body, week: doc.week, itemId: item?.id ?? null });
        added.notes++;
      });
    }
    for (const summary of doc.summaries) {
      signal?.throwIfAborted();
      const id = `v1-made-${summary.id}`;
      if (await have(id)) {
        report.already++;
        continue;
      }
      if (!summary.place || !found.files[summary.place]) continue;
      const markdown = await textAt(summary.place);
      if (markdown === null) {
        fail(`${summary.label} for ${doc.name}`, where, 'The file could not be read');
        continue;
      }
      const from = item ? [item] : [];
      const cards = isCards(summary) ? readV1Cards(markdown) : [];
      if (!cards.length) {
        await addMade(id, { paperId, title: `${summary.label}: ${about}`, body: markdown, week: doc.week, kind: /explain/i.test(summary.label) ? 'explainer' : 'summary', from });
        continue;
      }
      const schedule = v1.cards.get(summary.id);
      await db.write(async (tx) => {
        if (!(await fresh(tx, 'items', id))) return;
        const deck = await tx.decks.create({ id: `${id}-deck`, paperId, title: `Flashcards: ${about}`, sources: from.map((i) => ({ itemId: i.id, page: null })) });
        for (const [position, { front, back }] of cards.entries()) {
          await tx.cards.create({ id: `${id}-card-${position}`, deckId: deck.id, front, back, position, source: item ? { itemId: item.id, page: null } : null, ...scheduleFrom(schedule?.get(position)) });
        }
        await addItem(tx, { id, paperId, type: 'deck', title: deck.title, week: doc.week, deckId: deck.id });
        added.decks++;
      });
    }
  }

  for (const paper of v1.papers.values()) {
    next(paper.code);
    const paperId = papers.get(paper.id);
    const place = `${paper.place}/_Scratchpad.md`;
    if (!paperId || !found.files[place]?.size) continue;
    const words = await textAt(place);
    if (!words?.trim()) continue;
    const body = await keepPictures(files, words);
    await db.write(async (tx) => {
      const id = `v1-pad-${paper.id}`;
      if (!(await fresh(tx, 'items', id))) return;
      await addNote(tx, id, { paperId, title: 'Scratchpad', body });
      added.notes++;
    });
  }

  for (const sheet of v1.sheets) {
    next(sheet.title);
    const paperId = papers.get(sheet.paperId);
    if (!paperId) continue;
    const body = (await have(`v1-sheet-${sheet.id}`)) ? null : await textAt(sheet.place);
    if (body !== null) await addMade(`v1-sheet-${sheet.id}`, { paperId, title: sheet.title, body, week: null, kind: 'formula-sheet', from: [] });
  }

  for (const test of v1.tests) {
    next(test.name);
    const v1Paper = test.paperId ?? v1.docs.find((d) => test.docIds.includes(d.id))?.paperId ?? null;
    const paperId = (v1Paper && papers.get(v1Paper)) ?? null;
    // A paper that was deleted since took its tests along.
    if (v1Paper && !paperId) continue;
    // Two documents can be the same file, and so one item here.
    const covers = [...new Map(test.docIds.flatMap((id) => items.get(id) ?? []).map((i) => [i.id, i])).values()];
    const past = test.pastPaperId ? items.get(test.pastPaperId) : undefined;
    const over = test.dueDate ? test.dueDate < today : test.semesterId !== choices.current;
    await db.write(async (tx) => {
      const id = `v1-test-${test.id}`;
      if (!(await fresh(tx, 'tasks', id))) return;
      await tx.tasks.create({
        id, title: test.name, kind: /\b(exam|final)\b/i.test(test.name) ? 'exam' : 'test', paperId, dueDate: test.dueDate, coverage: covers.map((i) => i.id), details: past ? `Past paper: ${past.title}` : '',
        doneAt: over ? (test.dueDate ? midnight(test.dueDate) : Date.now()) : null, source: 'v1', externalId: test.id,
      });
      added.dates++;
    });
    if (!test.material || (await have(`v1-material-${test.id}`))) continue;
    const body = await textAt(test.material);
    if (body !== null && paperId) await addMade(`v1-material-${test.id}`, { paperId, title: `Study material: ${test.name}`, body, week: null, kind: 'summary', from: covers });
    else if (body !== null) fail(`Study material for ${test.name}`, '', 'It did not belong to any paper');
  }

  await db.write(async (tx) => {
    for (const a of v1.assignments) {
      const paperId = (a.paperId && papers.get(a.paperId)) ?? null;
      if (a.paperId && !paperId) continue;
      const id = `v1-task-${a.id}`;
      if (!(await fresh(tx, 'tasks', id))) continue;
      const over = a.dueDate ? a.dueDate < today : a.semesterId !== choices.current;
      await tx.tasks.create({ id, title: a.name, kind: a.exam ? 'exam' : 'assignment', paperId, dueDate: a.dueDate, doneAt: over ? (a.dueDate ? midnight(a.dueDate) : Date.now()) : null, source: 'v1', externalId: a.id });
      added.dates++;
    }
  });
  onProgress?.(total, total, '');
  return report;
}

export const isFull = (error: unknown) => /quota|space|full/i.test(`${(error as Error)?.name} ${(error as Error)?.message}`);

/** Makes the papers and terms that are not here yet. A paper with the same name that is open now is the same paper. */
async function addPapers(tx: Writer, v1: V1Library, choices: Choices, today: DateString, added: Counts, joined: Record<string, string>) {
  const papers = new Map<string, string>();
  const open = await listPapers(tx);
  let term: (Pick<Term, 'id'> & { made: boolean }) | null = null;
  for (const semester of v1.semesters) {
    if (!semester.papers.length) continue;
    const now = semester.id === choices.current;
    const id = `v1-term-${semester.id}`;
    const before = await tx.terms.get(id, { deleted: 'include' });
    let termId: string | null = before && !before.deletedAt ? before.id : null;
    if (now) {
      // The weeks they set up here are newer than anything version 1 knew.
      const running = currentTerm(await tx.terms.list(), today);
      if (termId) term = { id: termId, made: true };
      else if (running) {
        termId = running.id;
        term = { id: running.id, made: false };
      } else if (choices.start && !before) {
        const breaks = v1.breaks.flatMap((b) => wholeWeeks(b) ?? []);
        const weekCount = v1.termStart === choices.start ? weeksIn(choices.start, v1.termEnd, breaks) : null;
        termId = (await tx.terms.create({ id, name: semester.name, startDate: choices.start, breaks, ...(weekCount ? { weekCount } : {}) })).id;
        term = { id: termId, made: true };
      }
    } else if (!before) {
      // Version 1 did not know when an old semester was. The first thing added to it is close, and nothing counts weeks by it.
      const ids = new Set(semester.papers.map((p) => p.id));
      const first = Math.min(...v1.docs.filter((d) => ids.has(d.paperId) && d.addedAt).map((d) => d.addedAt));
      const year = /\b(19|20)\d\d\b/.exec(semester.name)?.[0];
      const startDate = Number.isFinite(first) ? localDate(new Date(first)) : `${year ?? today.slice(0, 4)}-01-01`;
      termId = (await tx.terms.create({ id, name: semester.name, startDate, archivedAt: Date.now() })).id;
    }
    for (const paper of semester.papers) {
      const to = await placeFor(paper, now, termId);
      if (to) papers.set(paper.id, to);
    }
  }
  return { papers, term };

  async function placeFor(paper: V1Paper, now: boolean, termId: string | null): Promise<string | null> {
    const id = `v1-paper-${paper.id}`;
    const before = await tx.papers.get(id, { deleted: 'include' });
    if (before) return before.deletedAt ? null : id;
    // One that was joined to a paper here the last time, which may have another name by now.
    const last = joined[paper.id] ? await tx.papers.get(joined[paper.id]!, { deleted: 'include' }) : undefined;
    if (last) return last.deletedAt ? null : last.id;
    const same = now ? open.find((p) => plainName(p.name) === plainName(paper.code)) : undefined;
    if (same) return same.id;
    const made = await tx.papers.create({
      id, name: paper.code, title: paper.name, colour: suggestColour(open), position: (open.at(-1)?.position ?? -1) + 1, termId, archivedAt: now ? null : Date.now(),
    });
    if (now) open.push(made);
    added.papers++;
    return id;
  }
}

/** Version 1 kept pictures inside the text. Here they are files, so that a note stays quick to open and to sync. */
async function keepPictures(files: FileStore, markdown: string): Promise<string> {
  let out = '';
  let at = 0;
  for (const m of markdown.matchAll(/data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/=]+)/g)) {
    const blob = await fetchData(m[1]!, m[2]!);
    out += markdown.slice(at, m.index);
    at = m.index + m[0].length;
    out += blob ? `uninote:files/${(await files.add(blob, `Picture.${m[1]!.split('/')[1]}`)).file.id}` : m[0];
  }
  return out + markdown.slice(at);
}
async function fetchData(type: string, data: string): Promise<Blob | null> {
  try {
    return new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type });
  } catch {
    return null;
  }
}
