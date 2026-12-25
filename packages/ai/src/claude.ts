import { checked, toBase64 } from './engine';
import { buildPrompt, CLAUDE_MAX_INPUT } from './tasks';
import { AiError, type AiAvailability, type AiEngine, type AiProblem, type GenerateRequest } from './types';

/**
 * Anthropic's Claude with the student's own API key. Desktop only: the key is kept and used outside the page, so this
 * only says what to ask. `features/ask/desktop.ts` carries it to the main process, which uses Anthropic's SDK.
 *
 * It is a key and not the student's Claude subscription because Anthropic does not let other apps use those.
 */

export const CLAUDE_MODELS = [
  { id: 'claude-opus-5-6', name: 'Opus', about: 'Best answers', input: 4, output: 20 },
  { id: 'claude-sonnet-5-6', name: 'Sonnet', about: 'Half the price', input: 2, output: 10 },
  { id: 'claude-haiku-5-5', name: 'Haiku', about: 'Cheapest and quickest', input: 0.1, output: 0.5 },
] as const;
export type ClaudeModel = (typeof CLAUDE_MODELS)[number]['id'];
export const isClaudeModel = (value: unknown): value is ClaudeModel => CLAUDE_MODELS.some((m) => m.id === value);

export interface ClaudeAsk {
  model: string;
  system: string;
  user: string;
  maxOutput: number;
  jsonSchema?: Record<string, unknown>;
  images?: { type: string; data: string }[];
}
/** `status` 0 means that it could not be reached. `body` is JSON: the answer, or Anthropic's word for what is wrong. */
export interface ClaudeReply {
  status: number;
  body: string;
}

export interface ClaudeOptions {
  hasKey: () => Promise<boolean>;
  model: () => Promise<ClaudeModel>;
  ask: (ask: ClaudeAsk, signal?: AbortSignal) => Promise<ClaudeReply>;
  online?: () => boolean;
}

export class ClaudeEngine implements AiEngine {
  readonly id = 'claude';
  readonly maxInput = CLAUDE_MAX_INPUT;
  private readonly options: ClaudeOptions;
  constructor(options: ClaudeOptions) {
    this.options = options;
  }

  async availability(): Promise<AiAvailability> {
    if (!(await this.options.hasKey())) return { ok: false, reason: 'not-set-up' };
    if (!(this.options.online ?? (() => navigator.onLine))()) return { ok: false, reason: 'offline' };
    return { ok: true, engine: 'claude' };
  }

  async generate<T>(request: GenerateRequest<T>): Promise<T> {
    const { task, input, images = [], signal } = request;
    if (request.audio) throw new AiError('not-set-up', 'Claude takes no audio');
    if (!(await this.options.hasKey())) throw new AiError('not-set-up');
    const model = await this.options.model();
    const pictures = await Promise.all(images.map(async (i) => ({ type: i.type, data: await toBase64(i) })));
    return checked(request, this.maxInput, async (retry) => {
      const { system, user, maxOutput, jsonSchema } = buildPrompt(task, input, retry);
      const reply = await this.options.ask({ model, system, user, maxOutput, ...(jsonSchema ? { jsonSchema } : {}), images: pictures }, signal);
      signal?.throwIfAborted();
      if (reply.status !== 200) throw claudeProblem(reply);
      const { text, stop } = read(reply.body);
      if (stop === 'refusal') throw new AiError('refused');
      // Cut short, or in the wrong shape. An empty reply cannot be used, so `checked` asks once more.
      return stop === 'end_turn' || stop === 'stop_sequence' ? String(text ?? '') : '';
    });
  }
}

const read = (body: string): { text?: unknown; stop?: unknown; error?: unknown } => {
  try {
    return (JSON.parse(body) ?? {}) as { text?: unknown };
  } catch {
    return {};
  }
};

/** What a reply that is not an answer means. */
export function claudeProblem({ status, body }: ClaudeReply): AiError {
  const { error } = read(body);
  const problem: AiProblem =
    status === 0 ? 'offline'
    : error === 'billing_error' || status === 402 ? 'billing'
    : status === 401 || status === 403 ? 'key'
    : status === 413 ? 'too-long'
    : status === 429 ? 'allowance-used'
    : status >= 500 || status === 408 ? 'busy'
    : 'failed';
  return new AiError(problem, `Claude answered ${status}`);
}
