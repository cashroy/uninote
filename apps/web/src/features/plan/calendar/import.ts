import type { Database, DateString, EventRecord, ExternalSource, Paper, Receipt, Task, TaskKind, Writer } from '@uninote/core';
import { matchCourse } from '../match';
import { kindOf } from '../quickAdd';
import type { CalendarEvent } from './ics';

export interface ImportResult {
  added: number;
  updated: number;
  /** Changed in the calendar, but the student had changed the same thing here. Theirs stays. */
  kept: number;
  /** New entries that were already over. */
  past: number;
  /** Expected in the calendar and not there. Never deleted. */
  missing: number;
  /** Course names with no paper. */
  courses: string[];
  /** What was added, for `undoImport`. */
  made: Receipt;
}

type TaskFields = NonNullable<Task['imported']>['fields'];
type EventFields = NonNullable<EventRecord['imported']>['fields'];

// Moodle's own words for these, in a few languages. Where a site uses others, the title is left as it is.
const DUE = /\s+(?:is due|is overdue|closes|should be completed|due)\s*$|\s+\((?:quiz|assignment|feedback|choice|lesson|workshop) closes\)\s*$|\s+closes \(.*\)\s*$/i;
const OPENS = /\b(?:opens|open for submissions?|öffnet|beginnt|s'ouvre|ouvre|abre|se abre|apre|si apre|åpner|öppnar|åbner|opent)\b/i;

/** Whether an entry is something to do by then. Moodle writes a deadline as a moment with no length, inside a course. */
export function asTask(event: CalendarEvent): { title: string; kind: TaskKind } | null {
  if (!event.instant || OPENS.test(event.title)) return null;
  const isDue = DUE.test(event.title);
  if (!isDue && !event.course) return null;
  const title = event.title.replace(DUE, '').trim() || event.title;
  const kind = kindOf(title);
  return { title, kind: kind === 'todo' ? 'assignment' : kind };
}

async function idFor(uid: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(uid)));
  return `cal-${[...hash.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/** Fields the student has not touched follow the calendar. The rest stay as they are. */
function merge<F extends object>(shown: F, before: F | undefined, now: F): { patch: Partial<F>; kept: boolean } {
  const patch: Partial<F> = {};
  let kept = false;
  for (const key of Object.keys(now) as (keyof F)[]) {
    if (shown[key] === now[key]) continue;
    if (!before || shown[key] === before[key]) patch[key] = now[key];
    else if (before[key] !== now[key]) kept = true;
  }
  return { patch, kept };
}

/**
 * Puts calendar entries in the plan. Safe to repeat: the same entry has the same id on every device, so it is
 * updated and never doubled. Ticks, papers, types and anything the student changed stay, and what they deleted
 * stays deleted.
 */
export async function importEvents(
  db: Database,
  events: readonly CalendarEvent[],
  { feed, source, papers, today }: { feed: string; source: ExternalSource; papers: readonly Paper[]; today: DateString },
): Promise<ImportResult> {
  const withIds = await Promise.all(events.map(async (event) => ({ event, id: await idFor(event.uid) })));
  return db.write(async (tx) => {
    const result: ImportResult = { added: 0, updated: 0, kept: 0, past: 0, missing: 0, courses: [], made: [] };
    const unmatched = new Set<string>();
    const ids = new Set(withIds.map((e) => e.id));
    const [tasks, records] = [await tx.tasks.list({ deleted: 'include' }), await tx.events.list({ deleted: 'include' })];
    const [taskOf, eventOf] = [new Map(tasks.filter(isKnown).map((t) => [t.id, t])), new Map(records.filter(isKnown).map((e) => [e.id, e]))];
    const open = new Set(papers.map((p) => p.id));

    // Where the student put a course before, on any device, is where the rest of it goes.
    const chosen = new Map<string, string>();
    for (const r of [...tasks, ...records]) if (r.imported?.course && r.paperId && open.has(r.paperId) && !r.deletedAt) chosen.set(r.imported.course, r.paperId);
    const paperFor = (course: string): string | null => {
      if (!course) return null;
      const id = matchCourse(course, papers)?.id ?? chosen.get(course) ?? null;
      if (!id) unmatched.add(course);
      return id;
    };

    for (const { event, id } of withIds) {
      const [task, record] = [taskOf.get(id), eventOf.get(id)];
      const asked = asTask(event);
      const known = task ?? record;
      // Only fills in a paper nobody has chosen. One the student took away stays away.
      const untouched = !known || (known.paperId === null && !known.imported?.paperId);
      const paperId = untouched ? paperFor(event.course) : known.paperId;
      const imported = { feed, course: event.course, paperId: untouched ? paperId : (known.imported?.paperId ?? null), missing: event.cancelled };
      if (task ?? (!record && asked)) {
        const fields: TaskFields = { title: asked?.title ?? event.title, dueDate: event.startDate, dueTime: event.startTime, details: event.details };
        if (task) {
          if (task.deletedAt) continue;
          const { patch, kept } = merge<TaskFields>(task, task.imported?.fields, fields);
          await tx.tasks.update(id, { ...patch, paperId, imported: { ...imported, fields } });
          count(patch, kept);
        } else if (event.startDate < today) result.past++;
        else if (!event.cancelled) {
          await tx.tasks.create({ id, ...fields, kind: asked!.kind, paperId, source, externalId: event.uid, imported: { ...imported, fields } });
          result.added++;
          result.made.push({ table: 'tasks', id });
        }
      } else {
        const { title, startDate, startTime, endDate, endTime, location, details } = event;
        const fields: EventFields = { title, startDate, startTime, endDate, endTime, location, details };
        if (record) {
          if (record.deletedAt) continue;
          const { patch, kept } = merge<EventFields>(record, record.imported?.fields, fields);
          await tx.events.update(id, { ...patch, paperId, imported: { ...imported, fields } });
          count(patch, kept);
        } else if (endDate < today) result.past++;
        else if (!event.cancelled) {
          await tx.events.create({ id, ...fields, paperId, source, externalId: event.uid, imported: { ...imported, fields } });
          result.added++;
          result.made.push({ table: 'events', id });
        }
      }
    }

    // Moodle only sends a stretch of time, so something outside it is not gone. Nothing is ever deleted here.
    const last = events.reduce((max, e) => (e.startDate > max ? e.startDate : max), '');
    const gone = (r: { id: string; deletedAt: unknown; imported: { feed: string; missing: boolean } | null }, date: string | null) =>
      !!feed && !r.deletedAt && r.imported?.feed === feed && !ids.has(r.id) && !!date && date >= today && date <= last;
    for (const t of tasks) {
      if (!gone(t, t.imported?.fields.dueDate ?? null)) continue;
      result.missing++;
      if (!t.imported!.missing) await tx.tasks.update(t.id, { imported: { ...t.imported!, missing: true } });
    }
    for (const e of records) {
      if (!gone(e, e.imported?.fields.startDate ?? null)) continue;
      result.missing++;
      if (!e.imported!.missing) await tx.events.update(e.id, { imported: { ...e.imported!, missing: true } });
    }
    result.courses = [...unmatched].sort();
    return result;

    function count(patch: object, kept: boolean) {
      if (Object.keys(patch).length) result.updated++;
      if (kept) result.kept++;
    }
  });
}

/** Deleted by the student, so it stays away. Taking back a whole import clears `imported`, so that can be tried again. */
const isKnown = (r: Task | EventRecord) => !r.deletedAt || !!r.imported;

export async function undoImport(db: Database, made: Receipt): Promise<void> {
  await db.write(async (tx) => {
    for (const { table, id } of made) {
      if (table !== 'tasks' && table !== 'events') continue;
      await tx[table].update(id, { imported: null });
      await tx[table].remove(id);
    }
  });
}

/** Puts everything from one course of a calendar into a paper. Things already in a paper stay there. */
export async function assignCourse(tx: Writer, course: string, paperId: string): Promise<void> {
  for (const t of await tx.tasks.list({ where: { paperId: null } })) if (t.imported?.course === course) await tx.tasks.update(t.id, { paperId });
  for (const e of await tx.events.list({ where: { paperId: null } })) if (e.imported?.course === course) await tx.events.update(e.id, { paperId });
}
