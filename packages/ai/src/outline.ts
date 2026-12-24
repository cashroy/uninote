import { addDays, daysBetween, isDateString } from '@uninote/core';
import { checkCitation, findQuote } from './cite';
import type { RawAssessment } from './schemas';
import { plainField } from './text';
import type { Passage } from './types';

/**
 * Assessments from a paper outline. `readOutline` finds them with plain rules, on the device, with no AI.
 * `checkOutline` takes what an AI found and holds it against the document. Either way the student
 * confirms each one before anything is saved.
 */

export type OutlineKind = 'assignment' | 'test' | 'exam' | 'other';

export interface FoundAssessment {
  title: string;
  kind: OutlineKind;
  /** Percent of the final grade. */
  weight: number | null;
  date: string | null;
  time: string | null;
  week: number | null;
  itemId: string;
  page: number | null;
  /** The line it came from, in the document's own words. Empty when it could not be found there. */
  quote: string;
  /** What the student should look at before saving. */
  check: { date?: 'not-in-outline' | 'day-or-month' | 'year-guessed'; weight?: 'not-in-outline'; source?: 'not-in-outline' };
}

export interface OutlineContext {
  today: string;
  /** Any day in week 1, when known. */
  termStart: string | null;
  /** Whether 03/04 is 3 April. Most of the world, but not the United States. */
  dayFirst: boolean;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
const DATES = new RegExp(
  [
    '(?<iso>\\b(\\d{4})-(\\d{1,2})-(\\d{1,2})\\b)',
    `(?<dmy>\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)?[ -]${MONTH}(?![a-z])(?:,?[ -](\\d{4})\\b)?)`,
    `(?<mdy>\\b${MONTH} (\\d{1,2})(?:st|nd|rd|th)?\\b(?!:| ?%)(?:,? (\\d{4})\\b)?)`,
    '(?<num>(?<![\\d/.])(\\d{1,2})[/.](\\d{1,2})[/.](\\d{4}|\\d{2})(?![\\d/%]))',
  ].join('|'),
  'gi',
);

interface FoundDate {
  date: string;
  start: number;
  end: number;
  yearGuessed: boolean;
  /** 03/04 could be either. */
  either: boolean;
}

const two = (n: number) => String(n).padStart(2, '0');

/** Every date in some text. A missing year is the first one that is not well before the term. */
export function findDates(text: string, { today, termStart, dayFirst }: OutlineContext): FoundDate[] {
  const out: FoundDate[] = [];
  const from = addDays(termStart ?? addDays(today, -120), -30);
  for (const m of text.matchAll(DATES)) {
    const g = m.groups!;
    let [year, month, day] = [0, 0, 0];
    let either = false;
    if (g.iso) [year, month, day] = [Number(m[2]), Number(m[3]), Number(m[4])];
    else if (g.dmy) [year, month, day] = [Number(m[8] ?? 0), monthOf(m[7]!), Number(m[6])];
    else if (g.mdy) [year, month, day] = [Number(m[12] ?? 0), monthOf(m[10]!), Number(m[11])];
    else {
      const [a, b] = [Number(m[14]), Number(m[15])];
      [day, month] = dayFirst ? [a, b] : [b, a];
      // Whichever way round is the only one that can be a date.
      if (month > 12) [day, month] = [month, day];
      else either = day <= 12 && day !== month;
      year = Number(m[16]);
      if (year < 100) year += 2000;
    }
    const yearGuessed = !year;
    if (yearGuessed) {
      year = Number(from.slice(0, 4));
      if (`${year}-${two(month)}-${two(day)}` < from) year++;
    }
    const date = `${year}-${two(month)}-${two(day)}`;
    if (month >= 1 && month <= 12 && isDateString(date) && year > 2000 && year < 2100) out.push({ date, start: m.index, end: m.index + m[0].length, yearGuessed, either });
  }
  return out;
}
const monthOf = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;

const TIME = /\b(?:(\d{1,2})(?:[:.](\d{2}))? ?([ap])\.?m\b\.?|([01]?\d|2[0-3]):([0-5]\d)\b|(noon|midday|midnight)\b)/i;
export function findTime(text: string): string | null {
  const m = TIME.exec(text);
  if (!m) return null;
  if (m[6]) return m[6].toLowerCase() === 'midnight' ? '23:59' : '12:00';
  if (m[4]) return `${two(Number(m[4]))}:${m[5]}`;
  const hour = Number(m[1]);
  if (hour < 1 || hour > 12) return null;
  return `${two((hour % 12) + (m[3]!.toLowerCase() === 'p' ? 12 : 0))}:${m[2] ?? '00'}`;
}

const WEIGHT = /(?<![\d.])(\d{1,3}(?:\.\d{1,2})?) ?(?:%|per ?cent\b|percent\b)/gi;
const WORK = /\b(assignments?|assessments?|tests?|exams?|examinations?|quiz(?:zes)?|essays?|reports?|projects?|presentations?|labs?|laborator(?:y|ies)|tutorials?|workshops?|portfolios?|participation|reflections?|reviews?|midterms?|finals?|coursework|homework|problem sets?|seminars?|posters?|theses|thesis|dissertation|exercises?|practicals?|case stud(?:y|ies)|journals?|proposals?)\b/i;
/** Lines about rules rather than work: pass marks, penalties, attendance, grade tables. */
const RULE = /\b(at least|minimum|to pass|pass mark|passing|penalt(?:y|ies)|deduct(?:ed|ion)?|per day|each day|late|extension|plagiarism|grade (?:range|scale|boundar)|total|must (?:achieve|obtain|get|attend)|or (?:more|higher|above))\b/i;

export function kindOf(title: string): OutlineKind {
  if (/\b(exams?|examinations?|finals?)\b/i.test(title)) return 'exam';
  if (/\b(tests?|midterms?|mid-terms?|quiz(?:zes)?)\b/i.test(title)) return 'test';
  if (/\b(participation|attendance|labs|tutorials|workshops|practicals)\b/i.test(title)) return 'other';
  return 'assignment';
}

function weightsIn(text: string) {
  return [...text.matchAll(WEIGHT)].map((m) => ({ value: Number(m[1]), start: m.index, end: m.index + m[0].length })).filter((w) => w.value > 0 && w.value <= 100);
}
const weekIn = (text: string): number | null => {
  const week = Number(/\b(?:week|wk)s? ?(\d{1,2})\b/i.exec(text)?.[1]);
  return week >= 1 && week <= 30 ? week : null;
};

/** What is left of a line once the date, weight and small words are taken out. */
function titleIn(line: string, context: OutlineContext): string {
  let rest = line;
  for (const { start, end } of [...findDates(line, context), ...weightsIn(line)].sort((a, b) => b.start - a.start)) rest = `${rest.slice(0, start)} | ${rest.slice(end)}`;
  rest = rest.replace(new RegExp(TIME.source, 'gi'), ' | ').replace(/\b(?:week|wk)s? ?\d{1,2}\b/gi, ' | ')
    .replace(/\b(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?\b\.?/gi, ' | ')
    .replace(/\b(?:due|worth|weight(?:ing|ed)?|on|by|at|before|submit(?:ted)?|date|is|of (?:the )?(?:final )?(?:grade|mark))\b:?/gi, ' | ');
  const pieces = rest.split(/[|\t]|\s[–—-]\s|[;•·]|\(\s*\)/).map((p) => p.replace(/^[\s\d.):,–—-]+(?=\p{L})|[\s:,(–—-]+$|^[\s:,).–—-]+/gu, '').trim()).filter((p) => /\p{L}{2}/u.test(p));
  const piece = pieces.find((p) => WORK.test(p)) ?? pieces[0] ?? '';
  return plainField(piece, 90);
}

/** Finds assessments by rule: a line, or a few lines that belong together, with a weight or a date. */
export function readOutline(passages: readonly Passage[], context: OutlineContext): FoundAssessment[] {
  const out: FoundAssessment[] = [];
  for (const { itemId, page, text } of passages) {
    const lines = text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const named = lines.map((l) => WORK.test(l) && l.length < 220);
    const facts = lines.map((l) => ({ weights: weightsIn(l), dates: findDates(l, context) }));
    for (let i = 0; i < lines.length; i++) {
      if (!named[i] || RULE.test(lines[i]!)) continue;
      // Cells of a table can each be on a line of their own. Look on until the next piece of work.
      let end = i;
      let { weights, dates } = facts[i]!;
      while (end - i < 4 && (!weights.length || !dates.length) && lines[end + 1] && !named[end + 1] && lines[end + 1]!.length < 60 && !RULE.test(lines[end + 1]!)) {
        end++;
        weights = weights.length ? weights : facts[end]!.weights;
        dates = dates.length ? dates : facts[end]!.dates;
      }
      if (!weights.length && !dates.length) continue;
      // A date alone is only enough for something that is clearly set work, not a class or a reading.
      if (!weights.length && !/\b(assignment|test|exam|examination|quiz|essay|report|project|presentation|midterm)\b/i.test(lines[i]!)) continue;
      const block = lines.slice(i, end + 1).join(' ');
      const title = titleIn(lines[i]!, context);
      if (!title || title.split(' ').length > 12) continue;
      const date = dates[0];
      out.push({
        title, kind: kindOf(title), weight: weights[0]?.value ?? null, date: date?.date ?? null, time: date || TIME.test(block) ? findTime(block) : null, week: weekIn(block), itemId, page,
        quote: lines[i]!.slice(0, 200), check: date?.either ? { date: 'day-or-month' } : date?.yearGuessed ? { date: 'year-guessed' } : {},
      });
      i = end;
    }
  }
  return merge(out);
}

const keyOf = (title: string) => title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Outlines often list the same thing twice: once with its weight, once in the calendar with its date. */
function merge(all: FoundAssessment[]): FoundAssessment[] {
  const byKey = new Map<string, FoundAssessment>();
  for (const one of all) {
    const had = byKey.get(keyOf(one.title));
    if (!had) byKey.set(keyOf(one.title), { ...one });
    else {
      if (!had.date && one.date) Object.assign(had, { date: one.date, time: had.time ?? one.time, check: { ...had.check, ...one.check } });
      had.weight ??= one.weight;
      had.week ??= one.week;
      had.time ??= one.time;
    }
  }
  return [...byKey.values()];
}

/**
 * Holds what an AI found against the document. Nothing is thrown away for being unproven, because the
 * student decides, but every date, weight and line that is not in the document is marked.
 */
export function checkOutline(raw: readonly RawAssessment[], passages: readonly Passage[], context: OutlineContext): FoundAssessment[] {
  return merge(raw.map((r): FoundAssessment => {
    const cited = r.quote ? checkCitation(passages, { source: r.source, quote: r.quote }) : undefined;
    const from = cited && passages[cited.passage]!;
    const check: FoundAssessment['check'] = cited ? {} : { source: 'not-in-outline' };
    const weight = Number.parseFloat(String(r.weight ?? '').replace('%', ''));
    const date = isDateString(r.date) && Math.abs(daysBetween(context.today, r.date)) < 800 ? r.date : null;
    const near = from ? around(from.text, r.quote) : '';
    if (date) {
      const all = passages.flatMap((p) => findDates(p.text, context));
      const seen = [...findDates(near, context), ...all].find((d) => d.date === date);
      const otherWay = all.some((d) => d.either && d.date.slice(0, 4) === date.slice(0, 4) && d.date.slice(5, 7) === date.slice(8) && d.date.slice(8) === date.slice(5, 7));
      if (seen?.either || (!seen && otherWay)) check.date = 'day-or-month';
      else if (!seen) check.date = 'not-in-outline';
      else if (seen.yearGuessed) check.date = 'year-guessed';
    }
    const hasWeight = weight > 0 && weight <= 100;
    if (hasWeight && !passages.some((p) => weightsIn(p.text).some((w) => w.value === weight) || new RegExp(`(?<![\\d.])${String(weight).replace('.', '\\.')}(?![\\d.])`).test(p.text))) check.weight = 'not-in-outline';
    const week = Number(r.week);
    return {
      title: r.title.slice(0, 90), kind: (['assignment', 'test', 'exam', 'other'] as const).find((k) => k === r.kind) ?? kindOf(r.title),
      weight: hasWeight ? weight : null, date, time: /^([01]\d|2[0-3]):[0-5]\d$/.test(r.time) ? r.time : null, week: week >= 1 && week <= 30 ? Math.round(week) : null,
      itemId: from?.itemId ?? passages[0]?.itemId ?? '', page: from?.page ?? null, quote: cited?.quote ?? '', check,
    };
  }));
}

const around = (text: string, quote: string) => {
  const at = findQuote(text, quote);
  return at ? text.slice(Math.max(0, at.start - 80), at.end + 120) : '';
};
