// Not '@uninote/core' itself: the Worker reads this file, and has no browser around it.
import type { QuizQuestion } from '@uninote/core/schema';
import type { Answer } from './cite';
import { sourceIndex } from './cite';
import { plainField } from './text';
import type { OutputSchema } from './types';

/**
 * The shapes a model must answer in. `jsonSchema` is sent along where the service can use it, but
 * `parse` never relies on that: it takes what it can use and throws, in a few words, when there is nothing.
 */

type Json = Record<string, unknown>;
const text: Json = { type: 'string' };
const object = (properties: Record<string, Json>): Json => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const list = (items: Json): Json => ({ type: 'array', items });
const oneOf = (...values: string[]): Json => ({ type: 'string', enum: values });

const record = (value: unknown): Json => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {});
/** The list under this name. Some models leave out the object around it. */
const listOf = (value: unknown, name: string): unknown[] => {
  const found = Array.isArray(value) ? value : record(value)[name];
  if (!Array.isArray(found)) throw new Error(`there was no list called "${name}"`);
  return found;
};

export const answerSchema: OutputSchema<Answer> = {
  name: 'answer',
  jsonSchema: object({ covered: { type: 'boolean' }, parts: list(object({ text, sources: list(object({ source: text, quote: text })) })) }),
  parse(value) {
    if (record(value).covered === false) return { covered: false, parts: [] };
    const parts = listOf(value, 'parts').slice(0, 20).flatMap((p) => {
      const { text: said, sources } = record(p);
      if (typeof said !== 'string' || !said.trim()) return [];
      return [{
        text: said.trim().slice(0, 4000),
        sources: (Array.isArray(sources) ? sources : []).slice(0, 6).map(record).map((s) => ({ source: String(s.source ?? ''), quote: String(s.quote ?? '').slice(0, 600) })),
      }];
    });
    if (!parts.length) throw new Error('"parts" was empty');
    return { covered: true, parts };
  },
};

/** For tasks whose result is Markdown. It is cleaned where it is shown or saved. */
export const textSchema: OutputSchema<string> = {
  name: 'text',
  jsonSchema: text,
  parse(value) {
    const all = typeof value === 'string' ? value.trim() : '';
    // Some models wrap the whole reply in a code fence.
    const inside = /^```(?:markdown|md)?\n([\s\S]*?)\n```$/.exec(all)?.[1] ?? all;
    if (!inside.trim()) throw new Error('the reply was empty');
    return inside.trim();
  },
};

export interface SpokenLine {
  /** Seconds from the start of the audio that was sent. */
  at: number;
  text: string;
}
const secondsOf = (time: unknown): number => String(time).split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
/** What was said in a recording. A time that makes no sense is the time of the line before. */
export const speechSchema: OutputSchema<SpokenLine[]> = {
  name: 'speech',
  jsonSchema: object({ lines: list(object({ at: text, text })) }),
  parse(value) {
    let last = 0;
    return listOf(value, 'lines').slice(0, 2000).flatMap((line) => {
      const { at, text: said } = record(line);
      const words = plainField(said, 4000);
      if (!words) return [];
      const seconds = secondsOf(at);
      if (Number.isFinite(seconds) && seconds > last) last = seconds;
      return [{ at: last, text: words }];
    });
  },
};

export interface MadeCard {
  front: string;
  back: string;
  /** Which passage, from 0. */
  source: number | null;
}

/** `sources` is how many passages were sent, so that a made-up source is noticed. */
export const cardsSchema = (sources: number): OutputSchema<MadeCard[]> => ({
  name: 'cards',
  jsonSchema: object({ cards: list(object({ front: text, back: text, source: text })) }),
  parse(value) {
    const seen = new Set<string>();
    const cards = listOf(value, 'cards').slice(0, 100).flatMap((c) => {
      const { front, back, source } = record(c);
      const card = { front: plainField(front, 1000), back: plainField(back), source: sourceIndex(source, sources) ?? null };
      const key = card.front.toLowerCase();
      if (!card.front || !card.back || seen.has(key)) return [];
      seen.add(key);
      return [card];
    });
    if (!cards.length) throw new Error('no card had both a front and a back');
    return cards;
  },
});

/** The shape the `quizzes` table keeps, without ids and with the passage number for a source. */
export type MadeQuestion = Omit<QuizQuestion, 'id' | 'source'> & { source: number | null };

const same = (a: string, b: string) => a.toLowerCase().replace(/[\s.]+/g, ' ').trim() === b.toLowerCase().replace(/[\s.]+/g, ' ').trim();
const LABEL = /^\(?[A-Fa-f][).:]\s+/;

export const quizSchema = (sources: number): OutputSchema<MadeQuestion[]> => ({
  name: 'quiz',
  jsonSchema: object({
    questions: list(object({ type: oneOf('choice', 'short'), prompt: text, options: list(text), answer: text, explanation: text, topic: text, source: text })),
  }),
  parse(value) {
    const questions = listOf(value, 'questions').slice(0, 60).flatMap((q): MadeQuestion[] => {
      const raw = record(q);
      const prompt = plainField(raw.prompt);
      const given = plainField(raw.answer);
      if (!prompt || !given) return [];
      const rest = { prompt, explanation: plainField(raw.explanation), topic: plainField(raw.topic, 80), source: sourceIndex(raw.source, sources) ?? null };
      if (raw.type !== 'choice') return [{ type: 'short', options: [], answer: given, ...rest }];
      const written = (Array.isArray(raw.options) ? raw.options : []).map((o) => plainField(o, 500)).filter(Boolean);
      const labelled = written.length > 1 && written.every((o) => LABEL.test(o));
      const options = [...new Set(labelled ? written.map((o) => o.replace(LABEL, '')) : written)].slice(0, 6);
      // The answer must be one of the options, word for word, or the question cannot be marked.
      const letter = /^\(?([A-Fa-f])[).:]?$/.exec(given)?.[1];
      const answer = options.find((o) => same(o, given)) ?? options.find((o) => same(o, given.replace(LABEL, '')))
        ?? (letter ? options[letter.toUpperCase().charCodeAt(0) - 65] : undefined);
      return options.length >= 2 && answer ? [{ type: 'choice', options, answer, ...rest }] : [];
    });
    if (!questions.length) throw new Error('no question could be used; an answer must match one of its options exactly');
    return questions;
  },
});

/** A second opinion on a short answer. The student gives the mark. */
export interface Marked {
  verdict: 'right' | 'partly' | 'wrong';
  why: string;
}

export const markSchema: OutputSchema<Marked> = {
  name: 'mark',
  jsonSchema: object({ verdict: oneOf('right', 'partly', 'wrong'), why: text }),
  parse(value) {
    const { verdict, why } = record(value);
    const said = String(verdict).toLowerCase().trim();
    if (said !== 'right' && said !== 'partly' && said !== 'wrong') throw new Error('"verdict" must be right, partly or wrong');
    return { verdict: said, why: plainField(why, 1000) };
  },
};

/** What the model says about one assessment. `outline.ts` checks it against the document. */
export interface RawAssessment {
  title: string;
  kind: string;
  weight: unknown;
  date: string;
  time: string;
  week: unknown;
  source: string;
  quote: string;
}

export const outlineSchema: OutputSchema<RawAssessment[]> = {
  name: 'outline',
  jsonSchema: object({
    assessments: list(object({ title: text, kind: oneOf('assignment', 'test', 'exam', 'other'), weight: text, date: text, time: text, week: text, source: text, quote: text })),
  }),
  parse(value) {
    return listOf(value, 'assessments').slice(0, 60).flatMap((a) => {
      const raw = record(a);
      const title = plainField(raw.title, 200);
      const string = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, 600) : '');
      return title ? [{ title, kind: string(raw.kind), weight: raw.weight, date: string(raw.date), time: string(raw.time), week: raw.week, source: string(raw.source), quote: string(raw.quote) }] : [];
    });
  },
};
