import type { Database, Reader } from './db';
import type { DateString } from './schema';
import { daysBetween } from './dates';

export type Theme = 'auto' | 'light' | 'dark';
export type DateFormat = 'auto' | 'dmy' | 'mdy' | 'ymd';
export type PaperWord = 'paper' | 'module' | 'course' | 'unit';

/** One letter and the lowest final mark that gets it, in percent. */
export interface GradeBand {
  letter: string;
  min: number;
}

/**
 * Preferences that follow the student between devices. To add one, add it here with its default.
 * Only values the student chose are stored, so a new device never overwrites them with defaults.
 * Anything for this device only belongs in `db.local`.
 */
export interface Settings {
  theme: Theme;
  dateFormat: DateFormat;
  paperWord: PaperWord;
  /** Set when first run is finished or skipped. */
  welcomed: boolean;
  /** Where the university is, e.g. `Pacific/Auckland`. Classes and deadlines are on its clock. Empty until something needs it. */
  timeZone: string;
  /** Letters for final marks, highest first. Empty shows percentages only. */
  gradeScale: GradeBand[];
  /** The most flashcards to start in one day, over every paper. */
  newCardsPerDay: number;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'auto',
  dateFormat: 'auto',
  paperWord: 'paper',
  welcomed: false,
  timeZone: '',
  gradeScale: [],
  newCardsPerDay: 20,
};

export async function readSettings(db: Reader): Promise<Settings> {
  const out = { ...DEFAULT_SETTINGS };
  for (const record of await db.settings.list()) {
    if (record.id in DEFAULT_SETTINGS && typeof record.value === typeof DEFAULT_SETTINGS[record.id as keyof Settings]) {
      Object.assign(out, { [record.id]: record.value });
    }
  }
  return out;
}

export async function writeSettings(db: Database, patch: Partial<Settings>): Promise<void> {
  await db.write(async (tx) => {
    for (const [key, value] of Object.entries(patch)) if (value !== undefined) await tx.settings.put(key, { value });
  });
}

export const PAPER_WORDS: Record<PaperWord, { one: string; many: string }> = {
  paper: { one: 'paper', many: 'papers' },
  module: { one: 'module', many: 'modules' },
  course: { one: 'course', many: 'courses' },
  unit: { one: 'unit', many: 'units' },
};

export interface DateStyle {
  format: DateFormat;
  /** For month and day names. Defaults to the device's language. */
  locale?: string;
}

const asDate = (date: DateString) => new Date(`${date}T00:00:00Z`);

/** `Fri 5 Mar`, `Fri, Mar 5` or `Fri 2027-03-05`, with the year only when it is not this year. */
export function formatDate(
  date: DateString,
  { format, locale }: DateStyle,
  options: { weekday?: boolean; year?: boolean } = {},
): string {
  const day = options.weekday
    ? new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(asDate(date))
    : '';
  if (format === 'ymd') return [day, date].filter(Boolean).join(' ');
  if (format === 'auto') {
    return new Intl.DateTimeFormat(locale, {
      ...(options.weekday ? { weekday: 'short' } : {}),
      day: 'numeric',
      month: 'short',
      ...(options.year ? { year: 'numeric' } : {}),
      timeZone: 'UTC',
    }).format(asDate(date));
  }
  const month = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' }).format(asDate(date));
  const [year, , d] = date.split('-');
  const number = String(Number(d));
  if (format === 'dmy') return [day, number, month, options.year ? year : ''].filter(Boolean).join(' ');
  return `${day ? `${day}, ` : ''}${month} ${number}${options.year ? `, ${year}` : ''}`;
}

/** `Today`, `Tomorrow`, `Friday` for the next week, otherwise the date. */
export function formatRelativeDate(date: DateString, today: DateString, style: DateStyle): string {
  const days = daysBetween(today, date);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  if (days > 1 && days < 7) return new Intl.DateTimeFormat(style.locale, { weekday: 'long', timeZone: 'UTC' }).format(asDate(date));
  return formatDate(date, style, { weekday: true, year: date.slice(0, 4) !== today.slice(0, 4) });
}
