import { PAPER_COLOURS, type Break, type ClassRecord, type DateString, type PaperColour, type TaskKind, type TimeString } from './schema';

/**
 * A copy that is sent by link: what may be in it, and how it is checked. The app checks it before sending, the Worker
 * before keeping it, and the app again after opening it, because by then it could be from anyone.
 *
 * `readShared` builds a new object out of what it knows. Anything else in there, such as a grade, a file or an id, cannot
 * get through. To share something new, add a field here with a limit, and keep the old ones working: links live for months.
 */
export const MAX_SHARE_BYTES = 1_000_000;
export const SHARE_DAYS = 90;

export interface SharedNote {
  kind: 'note';
  title: string;
  /** Markdown, without pictures or links into the maker's library. */
  body: string;
}
export interface SharedDeck {
  kind: 'deck';
  title: string;
  cards: { front: string; back: string }[];
}
export interface SharedWork {
  title: string;
  /** Null for marks that are not a piece of work, such as turning up. */
  kind: Exclude<TaskKind, 'todo'> | null;
  /** Percent of the final grade. */
  weight: number | null;
  dueDate: DateString | null;
  dueTime: TimeString | null;
}
export type SharedClass = Pick<ClassRecord, 'kind' | 'title' | 'weekday' | 'startTime' | 'endTime' | 'location' | 'weeks'>;
export interface SharedPaper {
  kind: 'paper';
  /** What the student calls it: `COMPX101`. */
  title: string;
  about: string;
  colour: PaperColour;
  term: { name: string; startDate: DateString; weekCount: number; breaks: Break[] } | null;
  work: SharedWork[];
  classes: SharedClass[];
}
export type Shared = SharedNote | SharedDeck | SharedPaper;

/** What the Worker says when a link cannot be made, opened or ended. */
export type ShareProblem =
  | 'wrong_origin' | 'signed_out' | 'not_set_up' | 'not_valid' | 'too_large' | 'too_many' | 'person_limit' | 'everyone_limit' | 'not_found' | 'failed';

/** 132 bits that nobody can guess. */
export const isShareCode = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{22}$/.test(v);
export const isShareKey = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{43}$/.test(v);

const LINK_REMOVED = '[link removed]';
const PRIVATE_HOST = /^localhost$|^[\d.]+$|^\[|\.(?:local|internal|lan|home|test)$|^[^.]+$/;
/** Course sites and the like. What is behind these is for the people in the course, and some of them hold a personal token. */
const COURSE_HOST = /(?:^|\.)(?:moodle|elearn|elearning|lms|canvas|blackboard|bb|brightspace|d2l|sakai|instructure|panopto|echo360|stream|vle)[\w-]*\./;
const COURSE_PATH = /\/moodle|\/pluginfile\.php|\/webservice\/|\/course\/view\.php|\/mod\/\w+\/|\/calendar\/export|\/login\b/;
const SECRET = /[?&#;](?:[\w-]*(?:token|secret|passw(?:or)?d|session|sesskey|signature|api_?key|credential)[\w-]*|key|sig|pwd|auth|code|jwt)=/;

/** Whether an address could let someone into something of the student's, or only works for them. */
export function isPrivateLink(address: string): boolean {
  const plain = address.replace(/\\/g, '').toLowerCase();
  if (SECRET.test(plain)) return true;
  const [, scheme, rest] = /^([a-z][a-z\d+.-]*):\/\/(.*)$/s.exec(plain) ?? ['', 'https', plain];
  if (scheme !== 'http' && scheme !== 'https') return true;
  const [host = '', ...path] = rest!.split(/(?=[/?#])/);
  if (host.includes('@')) return true;
  return PRIVATE_HOST.test(host.replace(/:\d*$/, '')) || COURSE_HOST.test(host) || COURSE_PATH.test(path.join(''));
}

/** Longer than any address someone would share. It also keeps the checks quick, whatever is sent. */
const LONGEST_LINK = 2000;
/** What only works in the maker's library, and files written out as text. */
const NOT_FOR_OTHERS = /^(?:uninote:|data:[\w.+-]+\/)/i;
const TRAILING = new Set('.,;:!?\'*_~');

/**
 * Takes private addresses out of plain text or Markdown, also ones that were typed without `https://`. What only means
 * something in the maker's own library goes too: links between notes, and pictures.
 */
export function dropPrivateLinks(text: string, onDrop: () => void = () => undefined): string {
  // Every address has one of these in it. Looking only around them is much quicker than looking at every word, which
  // matters in the Worker: it has very little time for each request.
  const sign = /[:=/]|www\./gi;
  let out = '';
  let done = 0;
  while (sign.exec(text)) {
    let from = sign.lastIndex - 1;
    let to = from + 1;
    while (from > done && LINK_LETTER.test(text[from - 1]!)) from--;
    while (to < text.length && LINK_LETTER.test(text[to]!)) to++;
    out += text.slice(done, from) + checkWord(text.slice(from, to), onDrop);
    done = to;
    sign.lastIndex = to;
  }
  return out + text.slice(done);
}
const LINK_LETTER = /[\w!#$%&'*+,\-./:;=?@\\~^{}]/;

function checkWord(word: string, onDrop: () => void): string {
  let end = word.length;
  while (end && TRAILING.has(word[end - 1]!)) end--;
  const bare = word.slice(0, end);
  const scheme = bare.indexOf('://');
  const linky = scheme >= 0 || /^www\./i.test(bare) || NOT_FOR_OTHERS.test(bare)
    // The end of an address, with something secret in it. Only `?` or `&` with `=` is not enough: maths and code are full of those.
    || (bare.includes('?') && SECRET.test(bare.slice(0, LONGEST_LINK).toLowerCase()))
    || /^[\w-]{1,63}(?:\.[\w-]{1,63}){0,9}\.[a-z]{2,24}\//i.test(bare);
  if (!linky) return word;
  const start = scheme < 0 ? 0 : scheme - /[a-z\d+.-]{0,20}$/i.exec(bare.slice(Math.max(0, scheme - 20), scheme))![0].length;
  if (NOT_FOR_OTHERS.test(bare) || bare.length > LONGEST_LINK || isPrivateLink(bare.slice(start))) {
    onDrop();
    return LINK_REMOVED + word.slice(end);
  }
  return word;
}

/** Characters that nobody can see, some of which can make text read as something else. */
// eslint-disable-next-line no-control-regex
const UNSEEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ufeff\ufff9-\ufffb]/g;

class NotValid extends Error {}

/** Refuses what is too long, rather than cutting it: half a note is worse than being told. */
function text(value: unknown, max: number, { lines = false, needed = false } = {}): string {
  if (typeof value !== 'string' || value.length > max) throw new NotValid();
  let clean = value.replace(/\r\n?/g, '\n').replace(UNSEEN, '');
  // Half an emoji. Looked for only when there is any, which most text does not have.
  if (/[\ud800-\udfff]/.test(clean)) clean = clean.replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '');
  const safe = dropPrivateLinks(lines ? clean : clean.replace(/\s+/g, ' ').trim());
  if (needed && !safe.trim()) throw new NotValid();
  return safe;
}
function list<T>(value: unknown, max: number, read: (one: Record<string, unknown>) => T): T[] {
  if (!Array.isArray(value) || value.length > max) throw new NotValid();
  return value.map((one: unknown) => {
    if (typeof one !== 'object' || !one) throw new NotValid();
    return read(one as Record<string, unknown>);
  });
}
function number(value: unknown, from: number, to: number): number {
  if (typeof value !== 'number' || !(value >= from && value <= to)) throw new NotValid();
  return value;
}
const whole = (value: unknown, from: number, to: number) => {
  if (!Number.isInteger(value)) throw new NotValid();
  return number(value, from, to);
};
function oneOf<const T>(value: unknown, options: readonly T[]): T {
  if (!options.includes(value as T)) throw new NotValid();
  return value as T;
}
function date(value: unknown): DateString {
  if (typeof value !== 'string' || !/^(?:19|20|21)\d\d-\d\d-\d\d$/.test(value)) throw new NotValid();
  const day = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== value) throw new NotValid();
  return value;
}
function time(value: unknown): TimeString {
  if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new NotValid();
  return value;
}
const maybe = <T>(value: unknown, read: (v: unknown) => T): T | null => (value === null ? null : read(value));

const TITLE = 200;

function read(value: Record<string, unknown>): Shared {
  const title = text(value.title, TITLE, { needed: true });
  switch (value.kind) {
    case 'note':
      return { kind: 'note', title, body: text(value.body, MAX_SHARE_BYTES, { lines: true, needed: true }) };
    case 'deck': {
      const cards = list(value.cards, 5000, (c) => ({ front: text(c.front, 20_000, { lines: true }), back: text(c.back, 20_000, { lines: true }) }));
      if (!cards.length) throw new NotValid();
      return { kind: 'deck', title, cards };
    }
    case 'paper':
      return {
        kind: 'paper', title, about: text(value.about, TITLE), colour: oneOf(value.colour, PAPER_COLOURS),
        term: maybe(value.term, (t) => list([t], 1, (one) => ({
          name: text(one.name, TITLE), startDate: date(one.startDate), weekCount: whole(one.weekCount, 1, 60),
          breaks: list(one.breaks, 20, (b) => ({ label: text(b.label, TITLE), startDate: date(b.startDate), weeks: whole(b.weeks, 1, 30) })),
        }))[0]!),
        work: list(value.work, 200, (w) => ({
          title: text(w.title, TITLE, { needed: true }), kind: maybe(w.kind, (k) => oneOf(k, ['assignment', 'test', 'exam'])),
          weight: maybe(w.weight, (n) => number(n, 0, 100)), dueDate: maybe(w.dueDate, date), dueTime: maybe(w.dueTime, time),
        })),
        classes: list(value.classes, 60, (c) => ({
          kind: oneOf(c.kind, ['lecture', 'lab', 'tutorial', 'workshop', 'other']), title: text(c.title, TITLE), weekday: whole(c.weekday, 1, 7),
          startTime: time(c.startTime), endTime: time(c.endTime), location: text(c.location, TITLE), weeks: maybe(c.weeks, (w) => {
            if (!Array.isArray(w) || w.length > 60) throw new NotValid();
            return w.map((n) => whole(n, 1, 60));
          }),
        })),
      };
    default:
      throw new NotValid();
  }
}

/** A clean copy of what was given, or null when it is not something that can be shared. */
export function readShared(value: unknown): Shared | null {
  if (typeof value !== 'object' || !value) return null;
  try {
    return read(value as Record<string, unknown>);
  } catch (error) {
    if (error instanceof NotValid) return null;
    throw error;
  }
}

/** The size that counts toward the limit. */
export const sharedBytes = (shared: Shared): number => new TextEncoder().encode(JSON.stringify(shared)).length;
