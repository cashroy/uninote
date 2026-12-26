import { addDays, type DateString, daysBetween, instantOf, isDateString, isZone, startOfWeek, type TimeString, weekday, zonedParts } from '@uninote/core';

/**
 * Reads calendar files (RFC 5545). The contents come from outside, so nothing in them is trusted: sizes are
 * capped, bad entries are skipped and counted, and everything stays plain text.
 */
export interface CalendarEvent {
  /** The calendar's own id. One date of a repeating event gets the date added. */
  uid: string;
  title: string;
  details: string;
  location: string;
  /** From CATEGORIES. In Moodle, the short name of the course. */
  course: string;
  startDate: DateString;
  startTime: TimeString | null;
  /** The last day, included. */
  endDate: DateString;
  endTime: TimeString | null;
  /** A moment rather than a stretch of time, which is how Moodle writes deadlines. */
  instant: boolean;
  cancelled: boolean;
}

export interface Calendar {
  events: CalendarEvent[];
  /** Entries that could not be read. */
  skipped: number;
  /** Repeating events whose pattern we do not know. Only the first date is there. */
  partRepeats: number;
  /** Time zones we do not know. Their times were read as the university's. */
  unknownZones: string[];
  /** More entries than we take. */
  cut: boolean;
}

export class NotCalendarError extends Error {
  override name = 'NotCalendarError';
}

export const MAX_BYTES = 2_000_000;
const MAX_EVENTS = 5000;
const MAX_REPEATS = 400;

interface Line {
  name: string;
  params: Map<string, string>;
  value: string;
}

function* unfold(text: string): Generator<string> {
  let line = '';
  for (const next of text.split(/\r\n|\n|\r/)) {
    if (next[0] === ' ' || next[0] === '\t') {
      if (line.length < 20_000) line += next.slice(1);
    } else {
      if (line) yield line;
      line = next.slice(0, 20_000);
    }
  }
  if (line) yield line;
}

/** `NAME;PARAM="a:b":value`. Colons and semicolons inside quotes do not count. */
function readLine(line: string): Line | null {
  const cuts: number[] = [];
  let quoted = false;
  let end = -1;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') quoted = !quoted;
    else if (!quoted && c === ';') cuts.push(i);
    else if (!quoted && c === ':') {
      end = i;
      break;
    }
  }
  if (end < 1) return null;
  const params = new Map<string, string>();
  const edges = [...cuts, end];
  for (let i = 0; i < cuts.length; i++) {
    const param = line.slice(edges[i]! + 1, edges[i + 1]);
    const at = param.indexOf('=');
    if (at > 0) params.set(param.slice(0, at).toUpperCase(), param.slice(at + 1).replace(/^"|"$/g, ''));
  }
  return { name: line.slice(0, edges[0]).toUpperCase(), params, value: line.slice(end + 1) };
}

const unescape = (value: string) => value.replace(/\\([nN,;\\])/g, (_, c: string) => (c.toLowerCase() === 'n' ? '\n' : c));
/** Plain text with nothing invisible in it: control characters, and marks that reverse the writing direction. */
const tidy = (value: string, most: number, lines = false) => {
  // eslint-disable-next-line no-control-regex -- removing them is the point
  const text = unescape(value).replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ufeff]/g, '');
  const out = (lines ? text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n') : text.replace(/\s+/g, ' ')).trim();
  return out.length > most ? `${out.slice(0, most - 1).trimEnd()}…` : out;
};

/** A date or time as written, before it is moved to the university's clock. */
interface Written {
  date: DateString;
  time: TimeString | null;
  /** Null when it has no zone, so it means whatever clock is on the wall. */
  zone: string | null;
}

export function readCalendar(text: string, zone: string): Calendar {
  const body = text.replace(/^\ufeff/, '').trimStart();
  if (!/^BEGIN:VCALENDAR\s*[\r\n]/i.test(body)) throw new NotCalendarError('This is not a calendar file.');
  const out: Calendar = { events: [], skipped: 0, partRepeats: 0, unknownZones: [], cut: false };
  const unknown = new Set<string>();

  const readTime = ({ params, value }: Line): Written | null => {
    const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/i.exec(value.trim());
    if (!match) return null;
    const date = `${match[1]}-${match[2]}-${match[3]}`;
    if (!isDateString(date) || date < '1970-01-02' || date > '2199-12-31') return null;
    if (!match[4]) return { date, time: null, zone: null };
    if (Number(match[4]) > 23 || Number(match[5]) > 59) return null;
    const time = `${match[4]}:${match[5]}`;
    if (match[7]) return { date, time, zone: 'UTC' };
    const named = params.get('TZID')?.replace(/^\/[^/]+\/[^/]+\//, '');
    if (!named) return { date, time, zone: null };
    if (isZone(named)) return { date, time, zone: named };
    unknown.add(named.slice(0, 60));
    return { date, time, zone: null };
  };
  const here = (w: Written): { date: DateString; time: TimeString | null } =>
    w.time && w.zone && w.zone !== zone ? zonedParts(instantOf(w.date, w.time, w.zone), zone) : { date: w.date, time: w.time };
  const minutes = (w: Written) => Date.parse(`${w.date}T${w.time ?? '00:00'}:00Z`) / 60_000;
  const later = (w: Written, by: number): Written => {
    const iso = new Date((minutes(w) + by) * 60_000).toISOString();
    return { date: iso.slice(0, 10), time: w.time && iso.slice(11, 16), zone: w.zone };
  };

  /** One entry for each date that was moved, to put in place of the pattern's own. */
  const moved = new Set<string>();
  const patterns: (() => void)[] = [];
  let planned = 0;

  const finish = (lines: Line[]) => {
    const get = (name: string) => lines.find((l) => l.name === name);
    const startLine = get('DTSTART');
    const start = startLine && readTime(startLine);
    if (!start) return void out.skipped++;
    const endLine = get('DTEND');
    let end = endLine ? readTime(endLine) : null;
    if (!end) end = later(start, duration(get('DURATION')?.value) ?? (start.time ? 0 : 1440));
    let length = minutes(end) - minutes(start);
    if (start.zone !== end.zone && start.time && end.time) {
      length = (instantOf(end.date, end.time, end.zone ?? zone) - instantOf(start.date, start.time, start.zone ?? zone)) / 60_000;
    }
    if (!(length >= 0) || length > 1440 * 366) length = start.time ? 0 : 1440;

    const title = tidy(get('SUMMARY')?.value ?? '', 200) || 'Untitled';
    const uid = tidy(get('UID')?.value ?? '', 300) || `${title}/${start.date}/${start.time ?? ''}`;
    const shared = {
      title,
      details: tidy(get('DESCRIPTION')?.value ?? '', 4000, true),
      location: tidy(get('LOCATION')?.value ?? '', 200),
      course: tidy(get('CATEGORIES')?.value ?? '', 200),
      cancelled: /^cancelled$/i.test(get('STATUS')?.value.trim() ?? ''),
      instant: start.time !== null && length === 0,
    };
    const add = (at: Written, id: string) => {
      if (out.events.length >= MAX_EVENTS) return void (out.cut = true);
      const from = here(at);
      // A whole-day event ends on the morning after its last day.
      const to = at.time ? here(later(at, length)) : { date: addDays(at.date, Math.max(1, Math.round(length / 1440)) - 1), time: null };
      out.events.push({ uid: id, ...shared, startDate: from.date, startTime: from.time, endDate: to.date, endTime: to.time });
    };

    const original = get('RECURRENCE-ID');
    const originally = original && readTime(original);
    if (originally) {
      const id = `${uid}/${originally.date}`;
      moved.add(id);
      return add(start, id);
    }
    const rule = get('RRULE')?.value;
    if (!rule) return add(start, uid);
    // Enough already, so do not work out dates that would only be thrown away.
    if (planned >= MAX_EVENTS) return void (out.cut = true);
    const dates = repeatDates(rule, start);
    if (!dates) {
      out.partRepeats++;
      return add(start, `${uid}/${start.date}`);
    }
    planned += dates.length;
    const except = new Set(lines.filter((l) => l.name === 'EXDATE').flatMap((l) => l.value.split(',').map((value) => readTime({ ...l, value })?.date)));
    // Waits until every entry has been read, because a moved date can come later in the file.
    patterns.push(() => {
      for (const date of dates) if (!except.has(date) && !moved.has(`${uid}/${date}`)) add({ ...start, date }, `${uid}/${date}`);
    });
  };

  const open: string[] = [];
  let lines: Line[] = [];
  let count = 0;
  for (const raw of unfold(body)) {
    const line = readLine(raw);
    if (!line) continue;
    if (line.name === 'BEGIN') {
      open.push(line.value.trim().toUpperCase());
      if (open.length > 20) throw new NotCalendarError('This calendar file is damaged.');
      if (open.at(-1) === 'VEVENT') lines = [];
    } else if (line.name === 'END') {
      const ended = open.pop();
      if (ended === 'VEVENT') {
        if (++count > MAX_EVENTS) {
          out.cut = true;
          break;
        }
        finish(lines);
      }
    } else if (open.at(-1) === 'VEVENT' && lines.length < 200) lines.push(line);
  }
  for (const add of patterns) add();
  // The same entry twice in one file: the last one is the newest.
  out.events = [...new Map(out.events.map((e) => [e.uid, e])).values()];
  out.unknownZones = [...unknown].slice(0, 5);
  return out;
}

/** Minutes in `P1DT2H30M`. */
function duration(value: string | undefined): number | null {
  const match = /^\+?P(?:(\d{1,3})W)?(?:(\d{1,4})D)?(?:T(?:(\d{1,4})H)?(?:(\d{1,5})M)?(?:\d{1,6}S)?)?$/i.exec(value?.trim() ?? '');
  if (!match) return null;
  const [w, d, h, m] = match.slice(1).map((n) => Number(n ?? 0)) as [number, number, number, number];
  return w * 10_080 + d * 1440 + h * 60 + m;
}

const DAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

/** Dates of a daily or weekly pattern, which is what timetables use. Null for anything else. */
function repeatDates(rule: string, start: Written): DateString[] | null {
  const parts = new Map(rule.toUpperCase().split(';').map((p) => p.split('=') as [string, string]));
  const freq = parts.get('FREQ');
  if (freq !== 'DAILY' && freq !== 'WEEKLY') return null;
  if ([...parts.keys()].some((k) => k && !['FREQ', 'INTERVAL', 'COUNT', 'UNTIL', 'BYDAY', 'WKST'].includes(k))) return null;
  const interval = Number(parts.get('INTERVAL') ?? 1);
  const count = Number(parts.get('COUNT') ?? MAX_REPEATS);
  const days = parts.get('BYDAY')?.split(',').map((d) => DAYS.indexOf(d) + 1) ?? [weekday(start.date)];
  if (!Number.isInteger(interval) || interval < 1 || interval > 400 || !Number.isInteger(count) || count < 1 || days.includes(0)) return null;
  if (freq === 'DAILY' && parts.has('BYDAY')) return null;
  if (parts.has('WKST') && parts.get('WKST') !== 'MO' && interval > 1) return null;
  const written = parts.get('UNTIL');
  let until = '9999-12-31';
  if (written) {
    const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})\d{2}Z)?/.exec(written);
    if (!match) return null;
    until = `${match[1]}-${match[2]}-${match[3]}`;
    if (!isDateString(until)) return null;
    // UNTIL is in UTC, while the dates are on the event's own clock.
    if (match[4] && start.zone && start.time) {
      const last = zonedParts(Date.parse(`${until}T${match[4]}:${match[5]}:00Z`), start.zone);
      until = last.time < start.time ? addDays(last.date, -1) : last.date;
    }
  }
  const out: DateString[] = [];
  const most = Math.min(count, MAX_REPEATS);
  // Never further than ten years, so a pattern without an end stops somewhere.
  for (let date = start.date; out.length < most && date <= until && daysBetween(start.date, date) < 3660; date = addDays(date, 1)) {
    const away = freq === 'DAILY' ? daysBetween(start.date, date) : daysBetween(startOfWeek(start.date), startOfWeek(date)) / 7;
    if (away % interval === 0 && (freq === 'DAILY' || days.includes(weekday(date)))) out.push(date);
  }
  return out;
}
