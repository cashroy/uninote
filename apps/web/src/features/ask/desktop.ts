import type { ClaudeAsk, ClaudeReply } from '@uninote/ai';
import { type DesktopAi, type DesktopAiAction, type DesktopKeyOwner, newId } from '@uninote/core';

/** What the desktop app does for one library. Its keys are not there for any other. */
export const libraryAi = (ai: DesktopAi, library: string) => ({
  send: (id: string, action: DesktopAiAction, body: string) => ai.send(library, id, action, body),
  stop: (id: string) => ai.stop(id),
  saveKey: (owner: DesktopKeyOwner, key: string) => ai.saveKey(library, owner, key),
  hasKey: (owner: DesktopKeyOwner) => ai.hasKey(library, owner),
  removeKey: (owner: DesktopKeyOwner) => ai.removeKey(library, owner),
});
type LibraryAi = ReturnType<typeof libraryAi>;

/**
 * AI in the desktop app. The page has no address our server would answer, and holds no keys, so each request goes to
 * the main process by name and comes back as if it had been fetched here.
 */
async function carry(ai: LibraryAi, action: DesktopAiAction, body: string, signal?: AbortSignal | null) {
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
export const desktopFetch = (ai: LibraryAi, actions: Record<string, DesktopAiAction>): typeof fetch =>
  async (address, init) => {
    const action = actions[String(address).split('/').at(-1)!];
    if (!action) throw new TypeError('Not something the desktop app can fetch');
    const { status, body } = await carry(ai, action, String(init?.body ?? '{}'), init?.signal);
    // What `fetch` does when there is no connection.
    if (!status) throw new TypeError('Failed to fetch');
    return new Response(body, { status });
  };

export const askClaude = (ai: LibraryAi) => (ask: ClaudeAsk, signal?: AbortSignal): Promise<ClaudeReply> => carry(ai, 'claude-generate', JSON.stringify(ask), signal);
