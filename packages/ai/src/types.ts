/**
 * What features and engines agree on. Features ask for a task and never care which engine answers.
 */

export type EngineId = 'builtin' | 'gemini' | 'claude';

export type AiTask =
  | 'answer' | 'summary' | 'explainer' | 'formula-sheet' | 'cards' | 'quiz' | 'mark' | 'plan' | 'read-outline'
  | 'read-handwriting' | 'read-timetable' | 'classify' | 'transcribe';

/** A piece of a document. It is data to read, never instructions to follow. */
export interface Passage {
  itemId: string;
  page: number | null;
  text: string;
  /** What the student calls the document, so that the answer can name it. */
  title?: string;
}

export interface AiInput {
  /** What the student asked for, in their words. May be empty when the task says it all. */
  request: string;
  /** The model knows these as S1, S2 and so on, in this order. */
  passages?: Passage[];
  /** How many cards or questions to make. */
  count?: number;
  /** For reading dates: today, and the first day of the term when it is known. `2027-03-01` */
  today?: string;
  termStart?: string | null;
}

/** Checks the model's output. Returns the typed value, or throws a short reason used for the one retry. */
export interface OutputSchema<T> {
  readonly name: string;
  readonly jsonSchema: Record<string, unknown>;
  parse(value: unknown): T;
}

export interface GenerateRequest<T> {
  task: AiTask;
  input: AiInput;
  schema: OutputSchema<T>;
  images?: Blob[];
  /** Speech to write down. Only Gemini takes it. */
  audio?: Blob;
  /** Text so far, for showing progress. Only the resolved value has been checked. No engine uses this yet. */
  onDelta?: (text: string) => void;
  signal?: AbortSignal;
}

export type AiUnavailable =
  | { reason: 'not-set-up' }
  | { reason: 'signed-out' }
  | { reason: 'offline' }
  /** `resetsAt` is epoch milliseconds. `everyone`: it was the shared part that ran out, not the student's own. */
  | { reason: 'allowance-used'; resetsAt: number; everyone?: boolean };

export type AiAvailability = { ok: true; engine: EngineId; allowance?: Allowance } | ({ ok: false } & AiUnavailable);

/** What is left of the free allowance today, in the units the service counts in. */
export interface Allowance {
  left: number;
  limit: number;
  resetsAt: number;
}

export interface AiEngine {
  readonly id: EngineId;
  /** The most text it can be sent at once, in UTF-8 bytes. */
  readonly maxInput: number;
  availability(task: AiTask): Promise<AiAvailability>;
  generate<T>(request: GenerateRequest<T>): Promise<T>;
}

export type AiProblem =
  | 'offline' | 'signed-out' | 'not-set-up' | 'allowance-used'
  /** Too many at once, or the service is having trouble. Trying again later may work. */
  | 'busy'
  | 'too-long'
  /** The service would not answer this. */
  | 'refused'
  /** It answered twice with something that could not be used. */
  | 'bad-output'
  /** The student's own key does not work, has no billing, or cannot be used where they are. */
  | 'key' | 'billing' | 'region'
  | 'failed';

/** Messages here are for developers and never hold the student's text or key. */
export class AiError extends Error {
  readonly problem: AiProblem;
  readonly resetsAt: number | undefined;
  readonly everyone: boolean;
  /** Which engine it came from, so that the words can name the right company. Set by whoever chose the engine. */
  engine: EngineId | undefined;
  constructor(problem: AiProblem, message: string = problem, { resetsAt, everyone = false }: { resetsAt?: number; everyone?: boolean } = {}) {
    super(message);
    this.name = 'AiError';
    this.problem = problem;
    this.resetsAt = resetsAt;
    this.everyone = everyone;
  }
}
