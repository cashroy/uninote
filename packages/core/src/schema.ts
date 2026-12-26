import type { Hlc } from './clock';

/**
 * The shape of the student's data. Everything here syncs, except `LocalEntry` and file bytes.
 *
 * Rules for changing it (see plan/CONTRACTS.md):
 *  - Only add. New fields must be optional or have a default, because older devices will send
 *    records without them.
 *  - Fields that only make sense together must be written together, in one `update`.
 *  - Dates a person picks are plain local strings (`2027-03-01`, `09:30`), never timestamps, so
 *    travelling does not move a deadline. Moments that happened are epoch milliseconds.
 */

/** `2027-03-01` */
export type DateString = string;
/** `09:30`, 24 hour */
export type TimeString = string;
/** Epoch milliseconds */
export type Millis = number;

export interface RecordBase {
  id: string;
  /** Latest clock stamp of any field. */
  updatedAt: Hlc;
  /** Device that made that latest change. */
  deviceId: string;
  /** Set when deleted. The record is kept as a tombstone so the delete can sync and be undone. */
  deletedAt: Hlc | null;
  createdAt: Millis;
}

export type PaperColour = 'slate' | 'blue' | 'teal' | 'green' | 'olive' | 'ochre' | 'clay' | 'plum' | 'violet';
export const PAPER_COLOURS: readonly PaperColour[] = [
  'blue', 'green', 'ochre', 'plum', 'teal', 'clay', 'violet', 'olive', 'slate',
];

export interface Paper extends RecordBase {
  /** What the student calls it: `COMPX101` or `Intro to Programming`. */
  name: string;
  /** Optional longer title shown under the name. */
  title: string;
  colour: PaperColour;
  position: number;
  termId: string | null;
  archivedAt: Millis | null;
  /** Set when "Recently deleted" was emptied, on a paper already deleted. */
  purgedAt: Millis | null;
  /** The final mark the student is aiming for, in percent. */
  targetGrade: number | null;
}

export interface Break {
  label: string;
  /** Monday of the first week off. */
  startDate: DateString;
  weeks: number;
}

export interface Term extends RecordBase {
  name: string;
  /** Any day in week 1. */
  startDate: DateString;
  /** Teaching weeks, not counting breaks. */
  weekCount: number;
  /** Weeks off in the middle. They do not get a week number. */
  breaks: Break[];
  archivedAt: Millis | null;
}

export type ItemType = 'file' | 'note' | 'recording' | 'link' | 'notebook' | 'deck' | 'quiz';
export type ItemKind =
  | 'slides' | 'lecture' | 'lab' | 'tutorial' | 'workshop' | 'assignment' | 'reading' | 'past-paper' | 'outline' | 'note' | 'other';

/** Anything that sits inside a paper. The content lives in the table that matches `type`. */
export interface Item extends RecordBase {
  paperId: string;
  type: ItemType;
  kind: ItemKind;
  title: string;
  /** Teaching week, or null for "not tied to a week". */
  week: number | null;
  position: number;
  fileId: string | null;
  noteId: string | null;
  recordingId: string | null;
  /** Set when `type` is `notebook`. */
  notebookId: string | null;
  /** Set when `type` is `deck`: flashcards. */
  deckId: string | null;
  /** Set when `type` is `quiz`: practice questions. */
  quizId: string | null;
  url: string | null;
  /** Set when "Recently deleted" was emptied, on something already deleted. It can no longer be restored. */
  purgedAt: Millis | null;
}

export interface Note extends RecordBase {
  title: string;
  /** Markdown. If two devices edit this at once, both versions are kept: see `conflictOf`. */
  body: string;
  paperId: string | null;
  /** Set when the note is pinned to one document. */
  itemId: string | null;
  /** This note is the other version of that note, kept because two devices edited it at once. */
  conflictOf: string | null;
}

/** `id` is the SHA-256 of the contents, so the same file added twice is one record. */
export interface FileRecord extends RecordBase {
  name: string;
  mime: string;
  size: number;
  /** Set by sync once the file is in the student's Drive. */
  driveId: string | null;
}

export interface SourceRef {
  itemId: string;
  /** Page or slide, from 1. */
  page: number | null;
  /** The handwritten page it came from, wherever that is now. Only for a student's own pages. */
  inkPage?: string;
}

/** Something made from documents: a summary, explainer or formula sheet. */
export interface Summary extends RecordBase {
  paperId: string;
  kind: 'summary' | 'explainer' | 'formula-sheet';
  title: string;
  body: string;
  sources: SourceRef[];
  /** Which engine wrote it, e.g. `builtin`, `gemini`, `claude`. */
  engine: string;
  /** The note that holds the text. When set, `body` is empty, and the note may have been edited since. */
  noteId: string | null;
}

export type TaskKind = 'assignment' | 'test' | 'exam' | 'todo';
export type ExternalSource = 'manual' | 'moodle' | 'outline' | 'timetable' | 'v1';

export interface Repeat {
  every: 'day' | 'week' | 'month';
  /** Every 2 weeks is 2. */
  interval: number;
  /** For weeks: the days it falls on, 1 for Monday to 7 for Sunday. Empty means the day it started on. */
  days: number[];
  /** For months: the day wanted, so that the 31st comes back after a short month. */
  monthDay: number | null;
  /** The last day it may fall on. */
  until: DateString | null;
}

/**
 * What a calendar said last time, next to what is shown. A field that still matches has not been touched by
 * the student, so the next import may change it. One that differs is theirs, and stays.
 */
export interface Imported<F> {
  /** The site it came from, or empty for a file. Never the link, which holds a secret. */
  feed: string;
  /** The course name in the calendar. */
  course: string;
  /** The paper the import put it in. If it is somewhere else now, the student moved it. */
  paperId: string | null;
  /** It should have been in the last import, and was not. */
  missing: boolean;
  fields: F;
}

export interface Task extends RecordBase {
  paperId: string | null;
  kind: TaskKind;
  title: string;
  dueDate: DateString | null;
  dueTime: TimeString | null;
  week: number | null;
  doneAt: Millis | null;
  details: string;
  /** For a test or exam: the items it covers. */
  coverage: string[];
  /** For a test or exam: the day each covered item was ticked off as gone over. */
  prep: Record<string, DateString>;
  source: ExternalSource;
  /** Id in the source, so importing twice updates instead of duplicating. */
  externalId: string | null;
  /** Ticking a task that repeats makes the next one. */
  repeat: Repeat | null;
  /** The first task of the series this one came from. */
  seriesId: string | null;
  imported: Imported<Pick<Task, 'title' | 'dueDate' | 'dueTime' | 'details'>> | null;
}

export interface EventRecord extends RecordBase {
  paperId: string | null;
  title: string;
  startDate: DateString;
  startTime: TimeString | null;
  endDate: DateString;
  endTime: TimeString | null;
  location: string;
  details: string;
  source: ExternalSource;
  externalId: string | null;
  imported: Imported<Pick<EventRecord, 'title' | 'startDate' | 'startTime' | 'endDate' | 'endTime' | 'location' | 'details'>> | null;
}

/** A weekly timetable slot. */
export interface ClassRecord extends RecordBase {
  paperId: string | null;
  termId: string | null;
  kind: 'lecture' | 'lab' | 'tutorial' | 'workshop' | 'other';
  title: string;
  /** 1 is Monday, 7 is Sunday. */
  weekday: number;
  startTime: TimeString;
  endTime: TimeString;
  location: string;
  /** Teaching weeks it runs in, or null for every week. */
  weeks: number[] | null;
  source: ExternalSource;
  externalId: string | null;
}

/** Something that counts toward the grade. */
export interface Assessment extends RecordBase {
  paperId: string;
  title: string;
  /** Percent of the final grade. */
  weight: number;
  score: number | null;
  outOf: number;
  taskId: string | null;
  /** Keeps the order of ones that were added in the same instant. Otherwise they go by when they were made. */
  position: number;
}

export interface Deck extends RecordBase {
  paperId: string;
  title: string;
  sources: SourceRef[];
}

export interface Card extends RecordBase {
  deckId: string;
  front: string;
  back: string;
  source: SourceRef | null;
  position: number;
  /** Spaced repetition state. Always write these together. */
  state: 'new' | 'learning' | 'review' | 'relearning';
  dueAt: Millis | null;
  stability: number;
  difficulty: number;
  /** How many answers the rest was worked out from. */
  reps: number;
  lapses: number;
  lastReviewedAt: Millis | null;
  /** Which short wait it is on while `state` is `learning` or `relearning`, from 0. */
  learningStep: number;
  /** The last answer, or 0 before the first. */
  lastRating: 0 | Review['rating'];
}

/** One answer to one card. Never edited. */
export interface Review extends RecordBase {
  cardId: string;
  deckId: string;
  /** 1 forgot, 2 hard, 3 good, 4 easy */
  rating: 1 | 2 | 3 | 4;
  reviewedAt: Millis;
  /** The card had never been answered before. Counts toward the day's new cards. */
  isNew: boolean;
}

export interface QuizQuestion {
  id: string;
  type: 'choice' | 'short';
  prompt: string;
  options: string[];
  answer: string;
  explanation: string;
  topic: string;
  source: SourceRef | null;
}

export interface Quiz extends RecordBase {
  paperId: string;
  taskId: string | null;
  title: string;
  questions: QuizQuestion[];
  /** What the questions are about, for those that do not say so themselves. */
  sources: SourceRef[];
}

export interface AttemptAnswer {
  questionId: string;
  /** Empty when it was not answered. */
  response: string;
  /** Null until it is marked. A question that was never answered stays null, and says nothing about what is known. */
  correct: boolean | null;
}

export interface Attempt extends RecordBase {
  /** Empty when the questions come from several quizzes. */
  quizId: string;
  paperId: string;
  /** The test it was practice for. */
  taskId: string | null;
  /** Set for practice under time. It is then marked at the end. */
  minutes: number | null;
  startedAt: Millis;
  finishedAt: Millis | null;
  /** One for each question asked, in the order asked, from the moment it starts. Read them with `answersOf`, which adds what follows. */
  answers: AttemptAnswer[];
  /**
   * What was answered, by its place in `answers`, each in a field of its own: two devices that answer different questions
   * while offline then both keep theirs.
   */
  [answer: `a${number}`]: Pick<AttemptAnswer, 'response' | 'correct'> | undefined;
}

export interface TranscriptSegment {
  /** Seconds from the start. */
  start: number;
  end: number;
  text: string;
}

export interface Recording extends RecordBase {
  paperId: string;
  fileId: string | null;
  title: string;
  durationSeconds: number;
  recordedAt: Millis;
  /** Moments the student marked, earliest first. */
  marks: RecordingMark[];
  /** How it was put together, for finding a moment that was noted while it was being made. Empty in older ones. */
  parts: RecordingPart[];
  /** Written once, when all of it is ready. Later corrections are in `e0`, `e1` and so on. */
  transcript: TranscriptSegment[];
  /** `waiting` until a device that can make a transcript has done so. */
  transcriptState: 'none' | 'waiting' | 'done' | 'failed';
  /** Changes each time a transcript is made, so that corrections to an older one are left out. */
  transcriptId: string | null;
  /** What was spoken, as a language code such as `en`. */
  language: string;
  /** Who is making the transcript, so that two devices do not both do it. It lapses, in case that device never comes back. */
  transcriptBy: { deviceId: string; until: Millis } | null;
  /**
   * The corrected words of one line of the transcript, each in a field of its own: a fix is then a few bytes to sync
   * and not a whole lecture, and two devices can fix different lines.
   */
  [line: `e${number}`]: { transcriptId: string; text: string } | null;
}

/** A piece of a recording. There are several when it was cut short and carried on. */
export interface RecordingPart {
  /** Counts from 0 in the order they were made. */
  segment: number;
  /** Where it starts and how long it is, in seconds. */
  at: number;
  seconds: number;
}

export interface RecordingMark {
  /** Seconds from the start. */
  at: number;
  label: string;
}

export interface FocusSession extends RecordBase {
  paperId: string | null;
  taskId: string | null;
  startedAt: Millis;
  minutes: number;
}

export type PageTemplate = 'blank' | 'ruled' | 'grid' | 'dotted' | 'cornell' | 'maths';
export type PageColour = 'white' | 'cream' | 'dark';

/** Handwriting: either pages of its own, or ink on top of a document. Its name is on the item. */
export interface Notebook extends RecordBase {
  paperId: string | null;
  /** Set when this is the writing on top of that document. */
  itemId: string | null;
  layout: 'pages' | 'endless';
  /** What a new page looks like. */
  template: PageTemplate;
  colour: PageColour;
}

export interface InkPage extends RecordBase {
  notebookId: string;
  /** Pages sort by this, then by id. A page put between two others takes a number between theirs. */
  position: number;
  template: PageTemplate;
  colour: PageColour;
  /** In points, 72 to the inch. The height of an endless page is only its least height. */
  width: number;
  height: number;
  turned: 0 | 90 | 180 | 270;
  /** For writing on a document: the page or slide this covers, from 1. */
  docPage: number | null;
  /**
   * How many parts of writing the page had when it was deleted. If more turn up, another device was
   * still writing on it, and the page comes back.
   */
  partsWhenDeleted: number | null;
  /** What was typed on the page, for search. Kept in step by whoever saves the page. */
  typed: string;
  /** What the handwriting says, once something has read it. The ink itself is never replaced. */
  reading: InkReading | null;
}

export interface InkReading {
  /** Markdown. The student may have corrected it. */
  text: string;
  /** Which ink was read (`inkStamp` in packages/ink). When it differs, there is newer writing. */
  ink: string;
  at: Millis;
  /** The student corrected it, so it is never replaced unless they ask. */
  edited?: true;
}

/** Writing that was done while something was being recorded. */
export interface InkHeard {
  recordingId: string;
  /** From the first to the last thing written, by the clock of the device it was written on. */
  from: Millis;
  to: Millis;
  /** The recording was in this piece of it at `from`, and this many seconds into that. See `Recording.parts`. */
  segment: number;
  seconds: number;
  /** The recording was paused, so it stayed there. */
  still?: true;
}

/**
 * Handwriting on one page, from one sitting. Only the window that started it adds to it, one part at
 * a time (`p0`, `p1`, ...), so two devices never write the same field and nothing can be replaced.
 * The parts are packed by `packages/ink`; see its README. Never write one by hand.
 */
export interface InkChunk extends RecordBase {
  pageId: string;
  startedAt: Millis;
  /** Ids of the files used by pictures in here. */
  files: string[];
  /** What was being recorded meanwhile. Left out when nothing was. */
  heard?: InkHeard[];
  [part: `p${number}`]: string | undefined;
}

/** A copy that was sent by link. Kept so that whoever made it can end it, from any of their devices. */
export interface Share extends RecordBase {
  kind: 'note' | 'deck' | 'paper';
  title: string;
  /** The item, or the paper, it was made from. It may be gone since. */
  sourceId: string;
  /** Opens the copy. Anyone who has it can. */
  code: string;
  /** Ends the link. Never shown, and never part of it. */
  key: string;
  expiresAt: Millis;
  endedAt: Millis | null;
}

/**
 * When each device last finished syncing, about once a day. `id` is the device. Whatever that device did before then has
 * reached Drive, so this says when something can be cleared for good.
 */
export interface DeviceRecord extends RecordBase {
  seenAt: Millis;
}

/** One synced preference. `id` is the name; see settings.ts for the list. */
export interface SettingRecord extends RecordBase {
  value: unknown;
}

export interface Tables {
  papers: Paper;
  terms: Term;
  items: Item;
  notes: Note;
  files: FileRecord;
  summaries: Summary;
  tasks: Task;
  events: EventRecord;
  classes: ClassRecord;
  assessments: Assessment;
  decks: Deck;
  cards: Card;
  reviews: Review;
  quizzes: Quiz;
  attempts: Attempt;
  recordings: Recording;
  focusSessions: FocusSession;
  notebooks: Notebook;
  inkPages: InkPage;
  inkChunks: InkChunk;
  shares: Share;
  devices: DeviceRecord;
  settings: SettingRecord;
}

export type TableName = keyof Tables;

/** Fields the database fills in. Callers never write these. */
export type BaseField = keyof RecordBase;
export type Fields<T extends TableName> = Omit<Tables[T], BaseField>;

interface TableDefinition<T extends TableName, D extends Partial<Fields<T>>> {
  /** Fields that can be used in `list({ where })` with an index. A field that is a list matches on any one of its values. */
  indexes: readonly (keyof Fields<T> & string)[];
  /** Used on create, and on read for records written before the field existed. */
  defaults: D;
  /** Text that must never be lost: when two devices edit it at once, both versions are kept. */
  keepBoth?: readonly (keyof Fields<T> & string)[];
}

const table =
  <T extends TableName>() =>
  <D extends Partial<Fields<T>>>(definition: TableDefinition<T, D>) =>
    definition;

export const TABLES = {
  papers: table<'papers'>()({
    indexes: ['termId'],
    defaults: { title: '', colour: 'blue' as PaperColour, position: 0, termId: null, archivedAt: null, purgedAt: null, targetGrade: null },
  }),
  terms: table<'terms'>()({
    indexes: [],
    defaults: { name: '', weekCount: 12, breaks: [] as Break[], archivedAt: null },
  }),
  items: table<'items'>()({
    indexes: ['paperId', 'fileId', 'noteId', 'recordingId'],
    defaults: {
      kind: 'other' as ItemKind, week: null, position: 0, fileId: null, noteId: null, recordingId: null, notebookId: null, deckId: null, quizId: null, url: null,
      purgedAt: null,
    },
  }),
  notes: table<'notes'>()({
    indexes: ['paperId', 'itemId', 'conflictOf'],
    defaults: { title: '', body: '', paperId: null, itemId: null, conflictOf: null },
    keepBoth: ['body'],
  }),
  files: table<'files'>()({ indexes: [], defaults: { mime: 'application/octet-stream', driveId: null } }),
  summaries: table<'summaries'>()({
    indexes: ['paperId'],
    defaults: { body: '', sources: [] as SourceRef[], engine: '', noteId: null },
  }),
  tasks: table<'tasks'>()({
    indexes: ['paperId', 'dueDate', 'externalId'],
    defaults: {
      paperId: null, kind: 'todo' as TaskKind, dueDate: null, dueTime: null, week: null, doneAt: null, details: '',
      coverage: [] as string[], prep: {} as Record<string, DateString>, source: 'manual' as ExternalSource, externalId: null, repeat: null, seriesId: null, imported: null,
    },
  }),
  events: table<'events'>()({
    indexes: ['paperId', 'startDate', 'externalId'],
    defaults: {
      paperId: null, startTime: null, endTime: null, location: '', details: '',
      source: 'manual' as ExternalSource, externalId: null, imported: null,
    },
  }),
  classes: table<'classes'>()({
    indexes: ['paperId', 'termId', 'externalId'],
    defaults: {
      paperId: null, termId: null, kind: 'lecture' as ClassRecord['kind'], title: '', location: '',
      weeks: null, source: 'manual' as ExternalSource, externalId: null,
    },
  }),
  assessments: table<'assessments'>()({
    indexes: ['paperId', 'taskId'],
    defaults: { weight: 0, score: null, outOf: 100, taskId: null, position: 0 },
  }),
  decks: table<'decks'>()({ indexes: ['paperId'], defaults: { sources: [] as SourceRef[] } }),
  cards: table<'cards'>()({
    indexes: ['deckId', 'dueAt'],
    defaults: {
      source: null, position: 0, state: 'new' as Card['state'], dueAt: null, stability: 0, difficulty: 0, reps: 0, lapses: 0,
      lastReviewedAt: null, learningStep: 0, lastRating: 0 as Card['lastRating'],
    },
  }),
  reviews: table<'reviews'>()({ indexes: ['cardId', 'deckId', 'reviewedAt'], defaults: { isNew: false } }),
  quizzes: table<'quizzes'>()({ indexes: ['paperId', 'taskId'], defaults: { taskId: null, questions: [] as QuizQuestion[], sources: [] as SourceRef[] } }),
  attempts: table<'attempts'>()({
    indexes: ['quizId', 'paperId'],
    defaults: { taskId: null, minutes: null, finishedAt: null, answers: [] as AttemptAnswer[] },
  }),
  recordings: table<'recordings'>()({
    indexes: ['paperId', 'fileId'],
    defaults: {
      fileId: null, durationSeconds: 0, marks: [] as RecordingMark[], parts: [] as RecordingPart[], transcript: [] as TranscriptSegment[],
      transcriptState: 'none' as Recording['transcriptState'], transcriptId: null, language: 'en', transcriptBy: null as Recording['transcriptBy'],
    },
  }),
  focusSessions: table<'focusSessions'>()({
    indexes: ['paperId', 'startedAt'],
    defaults: { paperId: null, taskId: null, minutes: 0 },
  }),
  notebooks: table<'notebooks'>()({
    indexes: ['paperId', 'itemId'],
    defaults: {
      paperId: null, itemId: null, layout: 'pages' as Notebook['layout'], template: 'ruled' as PageTemplate, colour: 'white' as PageColour,
    },
  }),
  inkPages: table<'inkPages'>()({
    indexes: ['notebookId'],
    defaults: {
      template: 'blank' as PageTemplate, colour: 'white' as PageColour, turned: 0 as InkPage['turned'], docPage: null, partsWhenDeleted: null, typed: '',
      reading: null as InkPage['reading'],
    },
  }),
  inkChunks: table<'inkChunks'>()({ indexes: ['pageId', 'files'], defaults: { files: [] as string[] } }),
  shares: table<'shares'>()({ indexes: [], defaults: { endedAt: null } }),
  devices: table<'devices'>()({ indexes: [], defaults: { seenAt: 0 } }),
  settings: table<'settings'>()({ indexes: [], defaults: {} }),
} as const;

export const TABLE_NAMES = Object.keys(TABLES) as TableName[];

/** A list field is indexed by each of its values. */
export const isListField = (table: TableName, field: string) => Array.isArray((TABLES[table].defaults as Record<string, unknown>)[field]);

export function isTableName(name: string): name is TableName {
  return Object.hasOwn(TABLES, name);
}

type DefaultsOf<T extends TableName> = keyof (typeof TABLES)[T]['defaults'];

/** What `create` needs: every field without a default, plus any others you want to set. */
export type NewRecord<T extends TableName> = Omit<Fields<T>, DefaultsOf<T>> &
  Partial<Pick<Fields<T>, DefaultsOf<T> & keyof Fields<T>>> & { id?: string };

export type Patch<T extends TableName> = Partial<Fields<T>>;
