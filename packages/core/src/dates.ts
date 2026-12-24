import type { DateString, Term } from './schema';

const DAY = 86_400_000;

const toDay = (date: DateString): number => {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d) / DAY;
};
const fromDay = (day: number): DateString => new Date(day * DAY).toISOString().slice(0, 10);
/** Monday of the week containing this day. Day 0 (1 Jan 1970) was a Thursday. */
const monday = (day: number) => day - ((((day + 3) % 7) + 7) % 7);

export function isDateString(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && fromDay(toDay(value)) === value;
}

/** Today, or any moment, as the calendar date where the student is. */
export function localDate(at: Date = new Date()): DateString {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${String(at.getFullYear()).padStart(4, '0')}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
}

export function addDays(date: DateString, days: number): DateString {
  return fromDay(toDay(date) + days);
}

/** Whole days from `from` to `to`. Negative when `to` is earlier. */
export function daysBetween(from: DateString, to: DateString): number {
  return toDay(to) - toDay(from);
}

export function startOfWeek(date: DateString): DateString {
  return fromDay(monday(toDay(date)));
}

/** 1 is Monday, 7 is Sunday. */
export function weekday(date: DateString): number {
  return toDay(date) - monday(toDay(date)) + 1;
}

export type TermMoment =
  | { state: 'before' | 'after'; week: null }
  | { state: 'break'; week: null; label: string }
  | { state: 'teaching'; week: number };

type TermShape = Pick<Term, 'startDate' | 'weekCount' | 'breaks'>;

/** Monday of each calendar week of the term, in order, with its teaching week or break. */
function calendar(term: TermShape): { monday: number; week: number | null; label: string }[] {
  const out: { monday: number; week: number | null; label: string }[] = [];
  const off = new Map<number, string>();
  for (const b of term.breaks) {
    for (let i = 0; i < b.weeks; i++) off.set(monday(toDay(b.startDate)) + i * 7, b.label);
  }
  let at = monday(toDay(term.startDate));
  let week = 1;
  // A break longer than a year is a mistake; stop rather than loop.
  for (let guard = 0; week <= term.weekCount && guard < 120; guard++, at += 7) {
    const label = off.get(at);
    out.push(label === undefined ? { monday: at, week: week++, label: '' } : { monday: at, week: null, label });
  }
  return out;
}

/** Where a date falls in a term: which teaching week, a break, or outside it. */
export function termMoment(term: TermShape, date: DateString): TermMoment {
  const weeks = calendar(term);
  const target = monday(toDay(date));
  if (!weeks.length || target < weeks[0]!.monday) return { state: 'before', week: null };
  const found = weeks.find((w) => w.monday === target);
  if (!found) return { state: 'after', week: null };
  return found.week === null ? { state: 'break', week: null, label: found.label } : { state: 'teaching', week: found.week };
}

/** Monday of a teaching week, or null if the term has no such week. */
export function weekStart(term: TermShape, week: number): DateString | null {
  const found = calendar(term).find((w) => w.week === week);
  return found ? fromDay(found.monday) : null;
}

/** The first day of week 1, given that `date` is in teaching week `week` and there was no break so far. */
export function termStartFrom(date: DateString, week: number): DateString {
  return addDays(startOfWeek(date), -(week - 1) * 7);
}

/** The term a student is most likely in: the one running, else the latest to have started, else the next one. */
export function currentTerm<T extends TermShape & Pick<Term, 'archivedAt'>>(terms: readonly T[], today: DateString): T | null {
  const open = terms.filter((t) => !t.archivedAt).sort((a, b) => (a.startDate < b.startDate ? 1 : -1));
  const running = open.find((t) => ['teaching', 'break'].includes(termMoment(t, today).state));
  return running ?? open.find((t) => t.startDate <= today) ?? open[open.length - 1] ?? null;
}
