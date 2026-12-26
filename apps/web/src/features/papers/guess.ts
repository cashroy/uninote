import type { ItemKind } from '@uninote/core';
import { extension, formatOf } from '../viewer/format';

/** Simple rules for where a new file goes. Always shown, and always easy to change. */
export interface Guess {
  kind: ItemKind;
  /** A number when the file says so, null when it belongs to no week, undefined when there is no clue. */
  week: number | null | undefined;
}

/** `COMPX101_Lab5-wk06.pdf` becomes `COMPX 101 Lab 5 wk 06`. */
const spaced = (name: string) =>
  name.replace(/\.[^.\s]+$/, '').replace(/[_\-.,()[\]+]+/g, ' ').replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').replace(/(\p{L})(\d)/gu, '$1 $2').replace(/\s+/g, ' ').trim();

// In order: the first that matches wins, so the more certain words come first.
const NAMES: [ItemKind, RegExp][] = [
  ['past-paper', /\b(past|previous|sample|practice|mock|specimen) (exam|paper|test|final|midterm)s?\b|\b(exam|test|final|midterm)\b.*\b(19|20) ?\d\d\b|\b(19|20)\d\d\b.*\b(exam|test|final|midterm)\b/i],
  ['outline', /\b(outline|syllabus|handbook)\b|\b(paper|course|module|unit|subject) (guide|information|info|details)\b/i],
  ['lab', /\b(lab|labs|laboratory|practical|prac)\b/i],
  ['tutorial', /\b(tut|tuts|tutorial|worksheet|workshop|seminar|exercises?|problem (set|sheet)|problems)\b/i],
  ['assignment', /\b(assignment|assign|assessment|asst|coursework|homework|hw|project|essay|brief|rubric)\b/i],
  ['slides', /\b(slides?|deck)\b/i],
  ['lecture', /\b(lecture|lectures|lec|lect)\b/i],
  ['reading', /\b(reading|readings|chapter|chap|ch|article|journal|textbook)\b/i],
];
const WEEK = /\b(?:week|wk|w|semaine|semana|woche) ?0?(\d{1,2})\b/i;
const NO_WEEK: readonly ItemKind[] = ['outline', 'past-paper'];

const weekIn = (text: string): number | undefined => {
  const week = Number(WEEK.exec(text)?.[1]);
  return week >= 1 && week <= 30 ? week : undefined;
};

export function guessFromName(file: { name: string; mime: string }): Guess {
  const name = spaced(file.name);
  const format = formatOf(file);
  let kind = NAMES.find(([, words]) => words.test(name))?.[0];
  // Lecture files that are looked at rather than listened to are slides.
  if (kind === 'lecture' && (format === 'pdf' || format === 'slides')) kind = 'slides';
  if (!kind) kind = format === 'slides' ? 'slides' : format === 'audio' || format === 'video' ? 'lecture' : 'other';
  return { kind, week: weekIn(name) ?? (NO_WEEK.includes(kind) ? null : undefined) };
}

/** Looks inside, once the words are read, for what the name did not say. Undefined when nothing is clear. */
export function guessFromText(pages: readonly string[], format: string): Partial<Guess> {
  const start = pages.slice(0, 2).join('\n').slice(0, 4000);
  const all = pages.slice(0, 12).join('\n').slice(0, 30_000);
  const average = pages.reduce((n, p) => n + p.length, 0) / Math.max(1, pages.length);
  const kind: ItemKind | undefined =
    /\b(time allowed|reading time|answer all( the)? questions|total marks|number of questions)\b/i.test(start) ? 'past-paper'
    : /\blearning outcomes\b/i.test(all) && /\b(assessments?|grading|weighting)\b/i.test(all) && /\b(contact|lecturer|convenor|coordinator|office hours|staff)\b/i.test(all) ? 'outline'
    : /\b(due (date|on|by)|submit (via|your|by|to|through)|submission|marking (criteria|schedule|rubric))\b/i.test(start) ? 'assignment'
    : /^\W*(lab|laboratory|practical)\b/im.test(start.slice(0, 300)) ? 'lab'
    : /^\W*(tutorial|worksheet|problem set)\b/im.test(start.slice(0, 300)) ? 'tutorial'
    : /\babstract\b/i.test(start) && /\b(doi|keywords|references|journal)\b/i.test(all) ? 'reading'
    : format === 'pdf' && pages.length >= 8 && average < 700 ? 'slides'
    : undefined;
  const week = weekIn(start.slice(0, 500));
  return { ...(kind ? { kind } : {}), ...(week ? { week } : kind && NO_WEEK.includes(kind) ? { week: null } : {}) };
}

const KEEP_ENDING = ['code', 'notebook', 'other', 'text'];

/** A name to show: without `.pdf`, and with spaces where someone used underscores. */
export function titleFrom(name: string, mime: string): string {
  const format = formatOf({ name, mime });
  if (KEEP_ENDING.includes(format) && !['txt', 'text'].includes(extension(name))) return name;
  return name.replace(/\.[^.\s]+$/, '').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim() || name;
}
