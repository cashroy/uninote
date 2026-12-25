import Anthropic from '@anthropic-ai/sdk';
import type { DesktopClaudeAnswer, DesktopClaudeAsk, DesktopReply } from '@uninote/core';

/**
 * Claude with the student's own Anthropic API key. Anthropic does not let other apps use someone's Claude
 * subscription, so version 1's way, through Claude Code, is gone on purpose. See packages/ai/README.md.
 *
 * The key is only used here, in the main process, and only for Anthropic. Errors are cut down to Anthropic's own fixed
 * words, because a message could repeat what was sent.
 */

/** Whether each model can hand a refused request to another one, and takes an effort setting. */
const MODELS: Record<string, { fallback: boolean }> = {
  'claude-opus-5-6': { fallback: true },
  'claude-sonnet-5-6': { fallback: true },
  'claude-haiku-5-5': { fallback: false },
};
const PICTURE = /^image\/(jpeg|png|webp|gif)$/;

/** Takes only what is known, so that nothing else can be asked for with the student's key. */
export function readAsk(body: unknown): DesktopClaudeAsk | null {
  const { model, system, user, maxOutput, jsonSchema, images } = (body ?? {}) as Record<string, unknown>;
  if (typeof model !== 'string' || !Object.hasOwn(MODELS, model) || typeof system !== 'string' || typeof user !== 'string' || !user) return null;
  if (typeof maxOutput !== 'number' || !(maxOutput > 0 && maxOutput <= 20_000)) return null;
  const pictures = (Array.isArray(images) ? images : []).slice(0, 10) as { type?: unknown; data?: unknown }[];
  if (!pictures.every((p) => PICTURE.test(String(p?.type)) && typeof p.data === 'string')) return null;
  return {
    model, system, user, maxOutput, images: pictures.map((p) => ({ type: String(p.type), data: String(p.data) })),
    ...(jsonSchema && typeof jsonSchema === 'object' ? { jsonSchema: jsonSchema as Record<string, unknown> } : {}),
  };
}

const client = (key: string, send: typeof fetch, baseURL = 'https://api.anthropic.com') =>
  // Everything is given here, so that nothing set up on this computer for other programs is picked up.
  new Anthropic({ apiKey: key, authToken: null, baseURL, fetch: send, maxRetries: 1, timeout: 5 * 60_000, logLevel: 'off', openTelemetry: false });

const reply = (status: number, body: object): DesktopReply => ({ status, body: JSON.stringify(body) });

function problem(error: unknown): DesktopReply {
  if (error instanceof Anthropic.APIUserAbortError || error instanceof Anthropic.APIConnectionError) return reply(0, {});
  if (error instanceof Anthropic.APIError) {
    // Too little credit comes as an ordinary bad request, told apart only by its words.
    const poor = error.type === 'billing_error' || /credit balance/i.test(error.message);
    return reply(typeof error.status === 'number' ? error.status : 500, { error: poor ? 'billing_error' : (error.type ?? 'api_error') });
  }
  return reply(500, { error: 'api_error' });
}

export async function askClaude(key: string, ask: DesktopClaudeAsk, send: typeof fetch, signal: AbortSignal, baseURL?: string): Promise<DesktopReply> {
  try {
    const message = await client(key, send, baseURL).beta.messages.stream({
      model: ask.model,
      // Thinking counts toward the limit, so leave room for it. Only what is used is paid for.
      max_tokens: ask.maxOutput * 2 + 8000,
      thinking: { type: 'adaptive' },
      output_config: { effort: 'medium', ...(ask.jsonSchema ? { format: { type: 'json_schema', schema: ask.jsonSchema } } : {}) },
      ...(MODELS[ask.model]!.fallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
      system: ask.system,
      messages: [{
        role: 'user',
        content: [
          ...(ask.images ?? []).map((i) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: i.type as 'image/png', data: i.data } })),
          { type: 'text', text: ask.user },
        ],
      }],
    }, { signal }).finalMessage();
    const text = message.content.map((block) => (block.type === 'text' ? block.text : '')).join('');
    return reply(200, { text, stop: message.stop_reason } satisfies DesktopClaudeAnswer);
  } catch (error) {
    return problem(error);
  }
}

/** Asks for the list of models, which costs nothing and sends nothing of the student's. */
export async function testClaudeKey(key: string, send: typeof fetch, baseURL?: string): Promise<DesktopReply> {
  try {
    await client(key, send, baseURL).models.list({ limit: 1 });
    return reply(200, {});
  } catch (error) {
    return problem(error);
  }
}
