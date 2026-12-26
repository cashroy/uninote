import { addDays, type DateString, type Repeat, startOfWeek, weekday } from '@uninote/core';

const two = (n: number) => String(n).padStart(2, '0');

/** The same day some months later, or the last day of that month when it is too short. */
export function addMonths(date: DateString, months: number, day = Number(date.slice(8))): DateString {
  const at = Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1 + months;
  const [year, month] = [Math.floor(at / 12), (at % 12) + 1];
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${String(year).padStart(4, '0')}-${two(month)}-${two(Math.min(day, last))}`;
}

/** The next time after `from`, or null when the series is over. */
export function nextDate(repeat: Repeat, from: DateString): DateString | null {
  const interval = Math.max(1, Math.floor(repeat.interval) || 1);
  let next: DateString;
  if (repeat.every === 'day') next = addDays(from, interval);
  else if (repeat.every === 'month') next = addMonths(from, interval, repeat.monthDay ?? undefined);
  else {
    const days = repeat.days.length ? [...repeat.days].sort((a, b) => a - b) : [weekday(from)];
    const later = days.find((d) => d > weekday(from));
    next = later ? addDays(from, later - weekday(from)) : addDays(startOfWeek(from), 7 * interval + days[0]! - 1);
  }
  return repeat.until && next > repeat.until ? null : next;
}

/** Where a series goes once the one due on `due` is ticked: past any that were missed, up to today. */
export function nextAfterDone(repeat: Repeat, due: DateString, today: DateString): DateString | null {
  let next = nextDate(repeat, due);
  for (let i = 0; next && next < today && i < 5000; i++) next = nextDate(repeat, next);
  return next;
}

/** Later dates of a series in a range, not counting `due` itself. */
export function comingDates(repeat: Repeat, due: DateString, from: DateString, to: DateString): DateString[] {
  const out: DateString[] = [];
  for (let at = nextDate(repeat, due), i = 0; at && at <= to && i < 5000; at = nextDate(repeat, at), i++) if (at >= from) out.push(at);
  return out;
}

/** The first day on or after `from` that fits the days of a weekly repeat. */
export function firstDate(repeat: Repeat, from: DateString): DateString {
  if (repeat.every !== 'week' || !repeat.days.length) return from;
  for (let i = 0; i < 7; i++) if (repeat.days.includes(weekday(addDays(from, i)))) return addDays(from, i);
  return from;
}

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const dayName = (day: number) => DAY_NAMES[day - 1] ?? '';
export const listWords = (words: readonly string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);

/** `Every Monday and Wednesday`, `Every 2 weeks`, `Every month until 5 Jun` */
export function describeRepeat(repeat: Repeat, date: (d: DateString) => string): string {
  const { every, interval, days, until } = repeat;
  const unit = interval > 1 ? `${interval} ${every}s` : every;
  const weekdays = days.length === 5 && [1, 2, 3, 4, 5].every((d) => days.includes(d));
  const names = listWords([...days].sort((a, b) => a - b).map(dayName));
  const text =
    every !== 'week' || !days.length ? `Every ${unit}`
    : interval > 1 ? `Every ${unit} on ${names}`
    : weekdays ? 'Every weekday'
    : `Every ${names}`;
  return until ? `${text} until ${date(until)}` : text;
}

/** How a repeat reads for the date it starts on, so that it does not drift. */
export function anchored(repeat: Repeat, due: DateString): Repeat {
  if (repeat.every === 'month') return { ...repeat, days: [], monthDay: repeat.monthDay ?? Number(due.slice(8)) };
  if (repeat.every === 'week') return { ...repeat, monthDay: null, days: repeat.days.length ? repeat.days : [weekday(due)] };
  return { ...repeat, days: [], monthDay: null };
}

