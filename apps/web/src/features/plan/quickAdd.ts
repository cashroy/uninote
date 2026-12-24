import {
  addDays, type DateFormat, type DateString, isDateString, type Paper, type Repeat, startOfWeek, type TaskKind, type Term, type TimeString,
  weekday, weekStart,
} from '@uninote/core';
import { matchPaper } from './match';
import { addMonths, anchored, firstDate } from './repeat';

/**
 * Reads one line such as "essay due fri 5pm COMP103 20%". Everything understood is a `part` that the screen
 * shows, and the student can say "not that" to any of them, which puts the words back in the title.
 * English only. It never guesses silently: where a line can be read two ways, `doubts` says so.
 */
export interface QuickAddContext {
  /** The university's date and time now. */
  today: DateString;
  time: TimeString;
  /** Which comes first in `3/4`. */
  order: 'dmy' | 'mdy';
  papers: readonly Pick<Paper, 'id' | 'name' | 'title'>[];
  term: Pick<Term, 'startDate' | 'weekCount' | 'breaks'> | null;
  /** Parts the student turned down, as `keyOf(part)`. */
  ignore?: ReadonlySet<string>;
}

export type PartKind = 'date' | 'time' | 'paper' | 'weight' | 'repeat';
export interface Part {
  kind: PartKind;
  /** The words it came from. */
  text: string;
}
export const keyOf = (part: Part) => `${part.kind}:${part.text.toLowerCase()}`;

/** Something read one way that could be meant another way. */
export type Doubt = { text: string } & ({ dueDate: DateString } | { dueTime: TimeString });

export interface QuickAdd {
  title: string;
  kind: TaskKind;
  dueDate: DateString | null;
  dueTime: TimeString | null;
  /** When a range was given, such as 2 to 3 pm. */
  endTime: TimeString | null;
  paperId: string | null;
  weight: number | null;
  repeat: Repeat | null;
  parts: Part[];
  doubts: Doubt[];
  /** Things worth knowing that need no answer. */
  notices: string[];
}

/** Day first or month first, from the student's setting, or else how the device writes dates. */
export function dateOrder(format: DateFormat, locale?: string): 'dmy' | 'mdy' {
  if (format === 'dmy') return 'dmy';
  if (format === 'mdy' || format === 'ymd') return 'mdy';
  const parts = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'numeric', year: 'numeric' }).formatToParts(0).map((p) => p.type);
  return parts.indexOf('day') < parts.indexOf('month') ? 'dmy' : 'mdy';
}

const DAY = 'mon(?:day)?|tue(?:s(?:day)?)?|wed(?:s|nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?';
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const MONTH = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const dayOf = (word: string) => DAYS.indexOf(word.slice(0, 3).toLowerCase()) + 1;
const monthOf = (word: string) => MONTHS.indexOf(word.slice(0, 3).toLowerCase()) + 1;
const DUE = '(?:(?:is\\s+)?due:?\\s+)?(?:(?:on|by|at|before|from|for|in)\\s+)?(?:the\\s+)?';
const UNTIL = '(?:until|till|til|to)\\s+(?:the\\s+)?';

const two = (n: number) => String(n).padStart(2, '0');
const clock = (h: number, m = 0): TimeString => `${two(h)}:${two(m)}`;
const make = (y: number, m: number, d: number): DateString | null => {
  const date = `${String(y).padStart(4, '0')}-${two(m)}-${two(d)}`;
  return m >= 1 && m <= 12 && d >= 1 && isDateString(date) ? date : null;
};

type Groups = (string | undefined)[];
interface Found {
  date: DateString;
  doubts?: Doubt[];
  notices?: string[];
}

export function readQuickAdd(input: string, context: QuickAddContext): QuickAdd {
  const { today, papers, term, order, ignore = new Set() } = context;
  const text = input.slice(0, 500).replace(/\s+/g, ' ');
  // Words already understood are blanked out, so nothing is read twice and positions stay the same.
  let left = text;
  const parts: Part[] = [];
  const doubts: Doubt[] = [];
  const notices: string[] = [];

  /** Looks for a pattern. `read` returns undefined to say "not this one", and the search goes on. */
  function take<R>(kind: PartKind, pattern: string, read: (groups: Groups, words: string) => R | undefined): R | undefined {
    for (const match of left.matchAll(new RegExp(`(?<![\\p{L}\\p{N}/.:-])(?:${pattern})(?![\\p{L}\\p{N}/])`, 'giu'))) {
      const words = match[0].trim();
      if (ignore.has(`${kind}:${words.toLowerCase()}`)) continue;
      const value = read(match.slice(1), words);
      if (value === undefined) continue;
      left = left.slice(0, match.index) + '\uE000'.repeat(match[0].length) + left.slice(match.index + match[0].length);
      parts.push({ kind, text: words });
      return value;
    }
    return undefined;
  }

  /** The next time this day of the year comes round. */
  const coming = (m: number, d: number): DateString | null => {
    for (let y = Number(today.slice(0, 4)), i = 0; i < 9; i++) {
      const date = make(y + i, m, d);
      if (date && date >= today) return date;
    }
    return null;
  };
  const inYear = (m: number, d: number, year: string | undefined) =>
    year ? make(Number(year.length === 2 ? `20${year}` : year), m, d) : coming(m, d);
  const checkDay = (date: DateString, day: string | undefined): string[] =>
    day && dayOf(day) !== weekday(date) ? [`${day[0]!.toUpperCase()}${day.slice(1)} does not match that date. The date was used.`] : [];

  function takeDate(before: string, kind: PartKind = 'date'): Found | undefined {
    const find = (pattern: string, read: (g: Groups, words: string) => Found | null | undefined) =>
      take<Found>(kind, before + pattern, (g, words) => read(g, words) ?? undefined);
    const onDay = `(?:(${DAY}),?\\s+)?`;
    return (
      find(`${onDay}(\\d{4})[-/.](\\d{1,2})[-/.](\\d{1,2})`, ([day, y, m, d]) => {
        const date = make(Number(y), Number(m), Number(d));
        return date ? { date, notices: checkDay(date, day) } : null;
      }) ??
      find(`${onDay}(\\d{1,2})(?:/(\\d{1,2})(?:/(\\d{4}|\\d{2}))?|([-.])(\\d{1,2})\\5(\\d{4}))`, ([day, a, slashB, slashY, , dashB, dashY], words) => {
        const [one, other, year] = [Number(a), Number(slashB ?? dashB), slashY ?? dashY];
        const dayFirst = inYear(other, one, year);
        const monthFirst = inYear(one, other, year);
        let [date, instead] = order === 'dmy' ? [dayFirst, monthFirst] : [monthFirst, dayFirst];
        if (!date) [date, instead] = [instead, null];
        if (!date) return null;
        // A weekday beside it settles which way round it is.
        if (day && instead && dayOf(day) === weekday(instead) && dayOf(day) !== weekday(date)) return { date: instead };
        const settled = day && dayOf(day) === weekday(date);
        const digits = /\d{1,4}[/.-].*$/.exec(words)?.[0] ?? words;
        return {
          date,
          ...(instead && instead !== date && !settled ? { doubts: [{ text: `${digits} can be read two ways.`, dueDate: instead }] } : {}),
          notices: checkDay(date, day),
        };
      }) ??
      find(`${onDay}(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH})\\.?(?:,?\\s+(20\\d\\d))?`, ([day, d, m, y]) => {
        const date = inYear(monthOf(m!), Number(d), y);
        return date ? { date, notices: checkDay(date, day) } : null;
      }) ??
      find(`${onDay}(${MONTH})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?!\\s*(?:am|pm|[:%]))(?:,?\\s+(20\\d\\d))?`, ([day, m, d, y]) => {
        const date = inYear(monthOf(m!), Number(d), y);
        return date ? { date, notices: checkDay(date, day) } : null;
      }) ??
      find(`(?:(${DAY})(?:,|\\s+of|\\s+in)?\\s+(?:week|wk)\\s?(\\d{1,2})|(?:week|wk)\\s?(\\d{1,2}),?\\s+(?:on\\s+)?(${DAY}))`, ([d1, w1, w2, d2]) =>
        inWeek(Number(w1 ?? w2), dayOf((d1 ?? d2)!))) ??
      find('day after tomorrow', () => ({ date: addDays(today, 2) })) ??
      find('(?:today|tonight)', () => ({ date: today })) ??
      find('(?:tomorrow|tmrw|tmr|tmw)', () => ({ date: addDays(today, 1) })) ??
      find('(?:in\\s+)?(\\d{1,3}|an?|one|two|three)\\s+(day|week|month)s?(?:\\s+(?:time|from\\s+now))?', ([n, unit], words) => {
        if (!/\bin\b|now|time/i.test(words)) return null;
        const count = { a: 1, an: 1, one: 1, two: 2, three: 3 }[n!.toLowerCase()] ?? Number(n);
        return { date: unit!.toLowerCase() === 'month' ? addMonths(today, count) : addDays(today, count * (unit!.toLowerCase() === 'week' ? 7 : 1)) };
      }) ??
      find(`(?:(next|this)\\s+)?(${DAY})(?:\\s+(next)\\s+week)?`, ([first, day, last]) => {
        const soon = addDays(today, (dayOf(day!) - weekday(today) + 7) % 7);
        if (last) return { date: addDays(startOfWeek(today), 6 + dayOf(day!)) };
        if (first?.toLowerCase() === 'next') {
          const date = addDays(startOfWeek(today), 6 + dayOf(day!));
          return { date, ...(soon > today && soon !== date ? { doubts: [{ text: `“Next ${day}” can mean two days.`, dueDate: soon }] } : {}) };
        }
        return { date: soon, ...(soon === today ? { doubts: [{ text: 'That is today.', dueDate: addDays(today, 7) }] } : {}) };
      }) ??
      find('next\\s+week', () => ({ date: addDays(startOfWeek(today), 7), notices: ['“Next week” was read as Monday.'] })) ??
      // "Week 5 quiz" is about week 5. Only "due week 5" or "in week 5" says when.
      find('(?:week|wk)\\s?(\\d{1,2})', ([w], words) => {
        if (!/^(?:is |due|in|by|on|before|until|till|til|to)\b/i.test(words)) return null;
        const found = inWeek(Number(w), 5);
        return found && { ...found, notices: [`Week ${w} was read as its Friday.`] };
      })
    );
  }
  function inWeek(week: number, day: number): Found | null {
    const start = term && weekStart(term, week);
    if (start) return { date: addDays(start, day - 1) };
    const problem = term ? `Your term has no week ${week}.` : 'Set which week it is in Settings, then weeks can be used as dates.';
    if (!notices.includes(problem)) notices.push(problem);
    return null;
  }

  // ---- repeats first, because "every mon" would otherwise be read as one Monday
  const basic = (every: Repeat['every'], interval = 1, days: number[] = []): Repeat => ({ every, interval, days, monthDay: null, until: null });
  let repeat =
    take('repeat', `(?:(?:is\\s+)?due:?\\s+)?every\\s+((?:${DAY})s?(?:\\s*(?:,|and|&|/|\\s)\\s*(?:and\\s+)?(?:${DAY})s?)*)`, ([list]) =>
      basic('week', 1, [...new Set([...list!.matchAll(new RegExp(DAY, 'gi'))].map((m) => dayOf(m[0])))].sort((a, b) => a - b))) ??
    take('repeat', '(?:every\\s+weekday|weekdays)', () => basic('week', 1, [1, 2, 3, 4, 5])) ??
    take('repeat', 'every\\s+(\\d{1,2}|other|second|two|three|four)\\s+(day|week|month)s?', ([n, unit]) => {
      const interval = { other: 2, second: 2, two: 2, three: 3, four: 4 }[n!.toLowerCase()] ?? Number(n);
      return interval ? basic(unit!.toLowerCase() as Repeat['every'], interval) : undefined;
    }) ??
    take('repeat', '(?:every\\s+(day|week|fortnight|month)|(daily|weekly|fortnightly|monthly))', ([a, b]) => {
      const word = (a ?? b)!.toLowerCase();
      return word[0] === 'd' ? basic('day') : word[0] === 'm' ? basic('month') : basic('week', word[0] === 'f' ? 2 : 1);
    }) ??
    null;
  const until = repeat ? takeDate(UNTIL, 'repeat') : undefined;

  const weight = take('weight', '(?:(?:is\\s+)?worth\\s+)?\\(?(\\d{1,3}(?:\\.\\d{1,2})?)\\s?(?:%|percent)\\)?', ([n]) => {
    const value = Number(n);
    return value > 0 && value <= 100 ? value : undefined;
  }) ?? null;

  // ---- times before dates, so that "2-3pm" is not half a date
  const hour = (h: string, m: string | undefined, half: string | undefined): TimeString | undefined => {
    const [n, minutes] = [Number(h), Number(m ?? 0)];
    if (minutes > 59) return undefined;
    if (!half) return n < 24 ? clock(n, minutes) : undefined;
    if (n < 1 || n > 12) return undefined;
    return clock((n % 12) + (half[0]!.toLowerCase() === 'p' ? 12 : 0), minutes);
  };
  const HALF = '([ap]\\.?m\\.?)';
  let endTime: TimeString | null = null;
  const timeDoubts: Doubt[] = [];
  const dueTime =
    take('time', `${DUE}(\\d{1,2})(?:[:.](\\d{2}))?\\s?${HALF}?\\s?(?:-|–|to)\\s?(\\d{1,2})(?:[:.](\\d{2}))?\\s?${HALF}`, ([h1, m1, a1, h2, m2, a2]) => {
      const end = hour(h2!, m2, a2);
      let start = hour(h1!, m1, a1 ?? a2);
      // "11-1pm" starts in the morning.
      if (start && end && !a1 && start > end) start = hour(h1!, m1, 'am');
      if (!start || !end || start >= end) return undefined;
      endTime = end;
      return start;
    }) ??
    take('time', `${DUE}(\\d{1,2}):(\\d{2})\\s?(?:-|–|to)\\s?(\\d{1,2}):(\\d{2})`, ([h1, m1, h2, m2]) => {
      const [start, end] = [hour(h1!, m1, undefined), hour(h2!, m2, undefined)];
      if (!start || !end || start >= end) return undefined;
      endTime = end;
      return start;
    }) ??
    take('time', `${DUE}(\\d{1,2})(?:[:.](\\d{2}))?\\s?${HALF}`, ([h, m, half], words) => {
      const time = hour(h!, m, half);
      if (time === '00:00') timeDoubts.push({ text: `${words} is the very start of the day.`, dueTime: '23:59' });
      return time;
    }) ??
    take('time', `${DUE}(\\d{1,2}):(\\d{2})`, ([h, m]) => {
      const time = hour(h!, m, undefined);
      // On a twelve hour clock these are nearly always the later one. A leading zero or 24 hour time is exact.
      if (time && !h!.startsWith('0') && (time === '11:59' || (time >= '01:00' && time < '07:00'))) {
        timeDoubts.push({ text: `${h}:${m} was read as the later one.`, dueTime: time });
        return clock(Number(h) + 12, Number(m));
      }
      return time;
    }) ??
    take('time', `${DUE}(?:noon|midday)`, () => '12:00') ??
    take('time', `${DUE}midnight`, () => {
      notices.push('Midnight was read as the end of that day.');
      return '23:59';
    }) ??
    take('time', '(?:(?:is\\s+)?due:?\\s+)?at\\s+(\\d{1,2})(?!\\s*%)', ([h]) => {
      const n = Number(h);
      if (n > 23) return undefined;
      if (n >= 1 && n <= 6) {
        timeDoubts.push({ text: `“At ${n}” was read as the afternoon.`, dueTime: clock(n) });
        return clock(n + 12);
      }
      return clock(n);
    }) ??
    null;

  const found = takeDate(DUE);
  let dueDate = found?.date ?? null;
  if (found) {
    doubts.push(...(found.doubts ?? []));
    notices.push(...(found.notices ?? []));
    if (dueDate! < today) notices.push('That date has passed.');
    // "Fri 9am" on a Friday afternoon means next week, not something already late.
    if (dueDate === today && dueTime && dueTime <= context.time && doubts.some((d) => 'dueDate' in d && d.text === 'That is today.')) {
      dueDate = addDays(today, 7);
      doubts.splice(0, doubts.length, { text: 'That time has passed today, so this is next week.', dueDate: today });
    }
  }
  doubts.push(...timeDoubts);
  if (repeat) {
    dueDate = firstDate(repeat, dueDate ?? (dueTime && dueTime <= context.time ? addDays(today, 1) : today));
    repeat = { ...anchored(repeat, dueDate), until: until?.date ?? null };
    if (repeat.until && repeat.until < dueDate) {
      notices.push('It would end before it starts, so the end was left out.');
      repeat.until = null;
    }
  } else if (!dueDate && dueTime) dueDate = dueTime > context.time ? today : addDays(today, 1);

  // ---- the paper: longest words first, so "Intro to Logic 2" wins over "Intro to Logic"
  let paperId: string | null = null;
  const names = papers.flatMap((p) => [p.name, p.title]).filter((n) => n.trim().length > 1).sort((a, b) => b.length - a.length);
  const literal = (name: string) =>
    name.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&').replace(/(\p{L})(?=\d)/gu, '$1[\\s-]?')).join('\\s*');
  for (const name of names) {
    paperId = take('paper', `(?:(?:for|in)\\s+)?#?(${literal(name)})`, ([word]) => matchPaper(word!, papers)?.id) ?? null;
    if (paperId) break;
  }
  paperId ??= take('paper', '(?:(?:for|in)\\s+)?#?(\\p{L}{2,8}[\\s-]?\\d{2,5}\\p{L}?)', ([word]) => matchPaper(word!, papers)?.id) ?? null;
  paperId ??= take('paper', '(?:(?:for|in)\\s+)?#?(\\p{L}{3,})', ([word]) => matchPaper(word!, papers)?.id) ?? null;
  if (!paperId) {
    const unknown = /(?<![\p{L}\p{N}])\p{L}{3,6}\d{3}(?![\p{L}\p{N}])/u.exec(left)?.[0];
    if (unknown && papers.length && !ignore.has(`paper:${unknown.toLowerCase()}`)) notices.push(`${unknown} did not match, so it stays in the name.`);
  }

  const title = left
    .replace(/\uE000+/g, '\uE000')
    .replace(/\s*\b(?:is\s+)?due:?\s*(?=\uE000|$)/giu, ' ')
    .replace(/\uE000/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/([,;:])(?:\s*[,;:])+/g, '$1')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,;:.–-]+|[\s,;:–-]+$/gu, '');
  return {
    title: title && title[0]!.toUpperCase() + title.slice(1),
    kind: kindOf(text), dueDate, dueTime, endTime, paperId, weight, repeat, parts, doubts, notices,
  };
}

/** What sort of thing a title is about. Studying for an exam is not an exam. */
export function kindOf(text: string): TaskKind {
  if (/^\s*(?:study|revise|revision|review|read|watch|email|buy|book|ask|practi[sc]e|prepare|prep|start|print|pack|return)\b/i.test(text)) return 'todo';
  if (/\b(?:exams?|finals?)\b/i.test(text)) return 'exam';
  if (/\b(?:tests?|quiz(?:zes)?|mid-?terms?)\b/i.test(text)) return 'test';
  if (/\b(?:due|assignments?|essays?|reports?|projects?|homework|hw|presentations?|coursework|problem sets?|psets?|dissertation|thesis)\b/i.test(text)) return 'assignment';
  return 'todo';
}
