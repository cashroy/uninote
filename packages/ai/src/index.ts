/**
 * Contract for AI. Types only: milestone 5 builds the engines.
 * Features ask for a task and never care which engine answers.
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
}

export interface AiInput {
  /** What the student asked for, in their words. */
  request: string;
  passages?: Passage[];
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
  /** Text so far, for showing progress. Only the resolved value has been checked. */
  onDelta?: (text: string) => void;
  signal?: AbortSignal;
}

export type AiUnavailable =
  | { reason: 'not-set-up' }
  | { reason: 'signed-out' }
  | { reason: 'offline' }
  /** `resetsAt` is epoch milliseconds. */
  | { reason: 'allowance-used'; resetsAt: number };

export type AiAvailability = { ok: true; engine: EngineId } | ({ ok: false } & AiUnavailable);

export interface AiEngine {
  readonly id: EngineId;
  availability(task: AiTask): Promise<AiAvailability>;
  generate<T>(request: GenerateRequest<T>): Promise<T>;
}
