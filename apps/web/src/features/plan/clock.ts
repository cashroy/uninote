import { type Database, type DateString, deviceZone, formatRelativeDate, instantOf, isZone, readSettings, type TimeString, writeSettings, zonedParts } from '@uninote/core';
import { useEffect, useState } from 'react';
import { useDates, useLibrary } from '../../data';

/**
 * Now, on the university's clock. Classes and deadlines are on that clock wherever the student is, so use this
 * `today` with them, not the one from `useLibrary()`, which is the device's.
 */
export function usePlanClock(every = 20_000) {
  const { settings } = useLibrary();
  const { date } = useDates();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const timer = setInterval(tick, every);
    // Timers stop while a computer sleeps or a page is hidden.
    document.addEventListener('visibilitychange', tick);
    addEventListener('focus', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
      removeEventListener('focus', tick);
    };
  }, [every]);
  const device = deviceZone();
  const zone = isZone(settings.timeZone) ? settings.timeZone : device;
  const { date: today, time } = zonedParts(now, zone);
  const there = zonedParts(now, device);
  return {
    now, zone, today, time,
    /** The device shows a different time from the university, so say whose time it is. */
    away: there.date !== today || there.time !== time,
    date,
    /** `Tomorrow`, `Friday`, or the date when it is further away. */
    relative: (d: DateString) => formatRelativeDate(d, today, { format: settings.dateFormat }),
  };
}

const clocks = new Map<string, Intl.DateTimeFormat>();
/** `5:00 pm` or `17:00`, the way the device writes it. */
export function showTime(time: TimeString): string {
  const format = clocks.get('') ?? new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
  clocks.set('', format);
  return format.format(Date.parse(`2027-01-01T${time}:00Z`));
}
export const showSpan = (from: TimeString, to: TimeString | null) => (to && to !== from ? `${showTime(from)} to ${showTime(to)}` : showTime(from));

/** `Auckland` for `Pacific/Auckland` */
export const zoneName = (zone: string) => zone.split('/').at(-1)!.replaceAll('_', ' ');

/** The first time something with a clock time is saved, this place becomes the university's. It can be changed in Settings. */
export async function keepZone(db: Database): Promise<string> {
  const { timeZone } = await readSettings(db);
  if (isZone(timeZone)) return timeZone;
  const zone = deviceZone();
  await writeSettings(db, { timeZone: zone });
  return zone;
}

/** `in 25 min`, `in 3 h`. Null when it is a day or more away, or past. */
export function countdown(date: DateString, time: TimeString, zone: string, now: number): string | null {
  const minutes = Math.ceil((instantOf(date, time, zone) - now) / 60_000);
  if (minutes < 1 || minutes >= 1440) return null;
  if (minutes < 60) return `in ${minutes} min`;
  const [h, m] = [Math.floor(minutes / 60), minutes % 60];
  return `in ${h} h${m && h < 3 ? ` ${m} min` : ''}`;
}
