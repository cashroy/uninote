import type { ClaudeAsk, ClaudeReply } from '@uninote/ai';
import { type DesktopAi, type DesktopAiAction, newId } from '@uninote/core';

/**
 * AI in the desktop app. The page has no address our server would answer, and holds no keys, so each request goes to
 * the main process by name and comes back as if it had been fetched here.
 */
async function carry(ai: DesktopAi, action: DesktopAiAction, body: string, signal?: AbortSignal | null) {
  signal?.throwIfAborted();
  const id = newId();
  const stop = () => void ai.stop(id);
  signal?.addEventListener('abort', stop, { once: true });
  try {
    const reply = await ai.send(id, action, body);
    signal?.throwIfAborted();
    return reply;
  } finally {
    signal?.removeEventListener('abort', stop);
  }
}

/** Stands in for `fetch` where an engine would call out. Only the last part of the address matters. */
export const desktopFetch = (ai: DesktopAi, actions: Record<string, DesktopAiAction>): typeof fetch =>
  async (address, init) => {
    const action = actions[String(address).split('/').at(-1)!];
    if (!action) throw new TypeError('Not something the desktop app can fetch');
    const { status, body } = await carry(ai, action, String(init?.body ?? '{}'), init?.signal);
    // What `fetch` does when there is no connection.
    if (!status) throw new TypeError('Failed to fetch');
    return new Response(body, { status });
  };

export const askClaude = (ai: DesktopAi) => (ask: ClaudeAsk, signal?: AbortSignal): Promise<ClaudeReply> => carry(ai, 'claude-generate', JSON.stringify(ask), signal);
