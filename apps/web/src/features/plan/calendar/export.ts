import { addDays, type ClassRecord, type DateString, type EventRecord, instantOf, type Paper, type Task, type Term, type TimeString } from '@uninote/core';
import { isOn } from '../timetable';

const escape = (text: string) => text.replace(/[\\;,]/g, '\\$&').replace(/\r\n|\n|\r/g, '\\n');
const day = (date: DateString) => date.replaceAll('-', '');

/** Lines may be 75 bytes long at most. Splits between characters, never inside one. */
function fold(line: string): string {
  const out: string[] = [];
  let [part, size] = ['', 0];
  for (const c of line) {
    const bytes = new TextEncoder().encode(c).length;
    if (size + bytes > 74) {
      out.push(part);
      [part, size] = ['', 0];
    }
    part += c;
    size += bytes;
  }
  return [...out, part].join('\r\n ');
}

/** The plan as a calendar file for another app: what is not done yet, events, and each class on its own date. */
export function writeCalendar({ tasks, events, classes, papers, terms, term, zone, today, now }: {
  tasks: readonly Task[]; events: readonly EventRecord[]; classes: readonly ClassRecord[]; papers: readonly Paper[];
  terms: readonly Term[]; term: Term | null; zone: string; today: DateString; now: number;
}): string {
  const stamp = (at: number) => `${new Date(at).toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`;
  const nameOf = (id: string | null) => papers.find((p) => p.id === id)?.name;
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//UniNote//Plan//EN', 'CALSCALE:GREGORIAN'];
  const add = (uid: string, title: string, paperId: string | null, from: [DateString, TimeString | null], to: [DateString, TimeString | null], extra: { location?: string; details?: string } = {}) => {
    const paper = nameOf(paperId);
    const at = ([date, time]: [DateString, TimeString | null], end: boolean) =>
      from[1] && time ? `:${stamp(instantOf(date, time, zone))}` : `;VALUE=DATE:${day(end ? addDays(date, 1) : date)}`;
    lines.push(
      'BEGIN:VEVENT', `UID:${uid}@uninote`, `DTSTAMP:${stamp(now)}`, `DTSTART${at(from, false)}`, `DTEND${at(to, true)}`,
      `SUMMARY:${escape(paper && !title.includes(paper) ? `${paper}: ${title}` : title)}`,
      ...(extra.location ? [`LOCATION:${escape(extra.location)}`] : []), ...(extra.details ? [`DESCRIPTION:${escape(extra.details)}`] : []), 'END:VEVENT',
    );
  };
  for (const t of tasks) if (t.dueDate && !t.doneAt) add(t.id, t.title, t.paperId, [t.dueDate, t.dueTime], [t.dueDate, t.dueTime], { details: t.details });
  for (const e of events) add(e.id, e.title, e.paperId, [e.startDate, e.startTime], [e.endDate, e.endTime ?? e.startTime], e);
  // Far enough for any term. Without a term there is no end, so half a year.
  for (const c of classes) {
    const days = terms.some((t) => t.id === c.termId) || term ? 400 : 182;
    for (let i = 0; i < days; i++) {
      const date = addDays(today, i);
      if (isOn(c, date, terms, term)) add(`${c.id}-${date}`, c.title || 'Class', c.paperId, [date, c.startTime], [date, c.endTime], { location: c.location });
    }
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
}
