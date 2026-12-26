import type { Prompt } from '@uninote/ai/server';
import { byteLength } from '@uninote/ai/server';

/**
 * The model behind the built-in AI, and what it costs. From Cloudflare's own pages on 24 December 2026:
 * https://developers.cloudflare.com/workers-ai/platform/pricing/ and .../models/gemma-4-26b-a4b-it/.
 * Check both again before changing the model.
 */
export const MODEL = '@cf/google/gemma-4-26b-a4b-it';
/** Neurons for a million tokens. That is also thousandths of a neuron for a thousand. */
const RATE = { input: 9091, output: 27_273 };

/** In thousandths of a neuron. */
export const costOf = (input: number, output: number) => Math.ceil((input * RATE.input + output * RATE.output) / 1000);

/** A picture is 1,120 tokens at most in Gemma 4. Cloudflare does not say which size it uses, so allow for more. */
const PICTURE = 2500;
const AROUND = 300;

export function estimate(prompt: Prompt, picture: boolean): { likely: number; most: number } {
  const bytes = byteLength(prompt.system) + byteLength(prompt.user);
  const extra = AROUND + (picture ? PICTURE : 0);
  return {
    // Ordinary writing is over four bytes a token.
    likely: costOf(bytes / 3.5 + extra, prompt.maxOutput * 0.6),
    // A token is never less than a byte, so this cannot be passed.
    most: costOf(bytes + byteLength(JSON.stringify(prompt.jsonSchema ?? '')) + extra, prompt.maxOutput),
  };
}

export interface AiBinding {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

export type Outcome =
  /** `cost` is null when the service did not say. */
  | { ok: true; text: string; cost: number | null }
  | { ok: false; error: 'used-up' | 'busy' | 'refused' | 'failed'; cost: number | null };

/** Long enough for the longest reply. After this the student is told, and the most it could cost stays counted. */
const PATIENCE = 90_000;

function inTime<T>(work: Promise<T>, patience: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error('Too slow')), patience)));
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

export async function runModel(ai: AiBinding, prompt: Prompt, picture: { type: string; data: string } | undefined, patience = PATIENCE): Promise<Outcome> {
  try {
    const reply = (await inTime(ai.run(MODEL, {
      messages: [
        { role: 'system', content: prompt.system },
        {
          role: 'user',
          content: picture ? [{ type: 'image_url', image_url: { url: `data:${picture.type};base64,${picture.data}` } }, { type: 'text', text: prompt.user }] : prompt.user,
        },
      ],
      max_completion_tokens: prompt.maxOutput,
      // Thinking would be paid for from the student's allowance.
      chat_template_kwargs: { enable_thinking: false },
      ...(prompt.jsonSchema ? { response_format: { type: 'json_schema', json_schema: { name: 'reply', schema: prompt.jsonSchema } } } : {}),
    }), patience)) as Reply;
    const { usage } = reply;
    const cost = usage?.prompt_tokens !== undefined && usage.completion_tokens !== undefined ? costOf(usage.prompt_tokens, usage.completion_tokens) : null;
    const choice = reply.choices?.[0];
    // Older models put it straight in `response`, already read when it is JSON.
    const content = choice?.message?.content ?? reply.response;
    if (choice?.finish_reason === 'content_filter') return { ok: false, error: 'refused', cost };
    if (content === undefined || content === null) return { ok: false, error: 'failed', cost };
    return { ok: true, text: typeof content === 'string' ? content : JSON.stringify(content), cost };
  } catch (error) {
    const said = String((error as Error)?.message ?? error);
    // The codes are from Cloudflare's list of errors. Nothing ran in the first two, so nothing is owed.
    if (/\b3036\b|daily free allocation/i.test(said)) return { ok: false, error: 'used-up', cost: 0 };
    if (/\b(3040|5028|5007|3042|5035)\b|capacity/i.test(said)) return { ok: false, error: 'busy', cost: 0 };
    return { ok: false, error: 'failed', cost: null };
  }
}

interface Reply {
  choices?: { message?: { content?: unknown }; finish_reason?: string }[];
  response?: unknown;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}
