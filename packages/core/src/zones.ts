import { addDays } from './dates';
import type { DateString, Millis, TimeString } from './schema';

/**
 * Between moments and the clock on the wall of one place.
 *
 * Classes and deadlines are kept as the university's wall clock (`2027-03-01`, `09:00`), so a 9 am class
 * stays at 9 am when the clocks change. Turn them into a moment only to compare or count down.
 */

const formats = new Map<string, Intl.DateTimeFormat>();
function format(zone: string): Intl.DateTimeFormat {
  let found = formats.get(zone);
  if (!found) {
    found = new Intl.DateTimeFormat('en-US-u-ca-gregory-nu-latn', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    formats.set(zone, found);
  }
  return found;
}

export const deviceZone = (): string => new Intl.DateTimeFormat().resolvedOptions().timeZone;

export function isZone(zone: string): boolean {
  if (!zone) return false;
  try {
    format(zone);
    return true;
  } catch {
    return false;
  }
}

/** The clock there, written as if it were UTC, in milliseconds. */
function wall(at: Millis, zone: string): Millis {
  const p: Record<string, number> = {};
  for (const { type, value } of format(zone).formatToParts(at)) p[type] = Number(value);
  return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!);
}

/** The date and time on the wall in `zone` at a moment. */
export function zonedParts(at: Millis, zone: string): { date: DateString; time: TimeString } {
  const iso = new Date(wall(at, zone)).toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}

/**
 * The moment a wall clock in `zone` shows this. When the clocks go back and a time happens twice, the first one.
 * When they go forward and it never happens, the same distance after the gap: 02:30 becomes 03:30.
 */
export function instantOf(date: DateString, time: TimeString, zone: string): Millis {
  const wanted = Date.parse(`${date}T${time}:00Z`);
  if (zone === 'UTC') return wanted;
  const offset = (at: Millis) => wall(at, zone) - Math.floor(at / 1000) * 1000;
  const [before, after] = [offset(wanted - 86_400_000), offset(wanted + 86_400_000)];
  if (before !== after && wall(wanted - before, zone) !== wanted && wall(wanted - after, zone) === wanted) return wanted - after;
  return wanted - before;
}

/** The last moment something due then is still on time. With no time, the end of that day. */
export const dueInstant = (date: DateString, time: TimeString | null, zone: string): Millis =>
  time ? instantOf(date, time, zone) : instantOf(addDays(date, 1), '00:00', zone);
