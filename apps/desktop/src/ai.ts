import type { DesktopReply } from '@uninote/core';
import { app, net } from 'electron';
import { askClaude, readAsk, testClaudeKey } from './claude';
import type { registerGoogle } from './google';
import { answer, type Page } from './ipc';
import { Keys } from './keys';
import { canKeep, Secret } from './secrets';

/**
 * AI for the desktop app. The page says which of a few fixed things it wants. The addresses, the sign-in and the
 * student's own keys stay here, so a page that was tricked still could not read a key or send it anywhere else.
 * Nothing that is sent or answered may be logged.
 */
const GEMINI = 'https://generativelanguage.googleapis.com/v1beta';
/** Enough for ten minutes of sound. */
const MAX_BODY = 24_000_000;
const KEY = /^[\w.-]{20,300}$/;

export const reply = (status: number, body: object = {}): DesktopReply => ({ status, body: JSON.stringify(body) });

/** Without cookies, and never on to another address, where a key could follow. */
export const send = ((address: string | URL | Request, init: RequestInit = {}) =>
  net.fetch(address as string, { ...init, credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer' } as RequestInit)) as typeof fetch;

export const read = async (response: Response): Promise<DesktopReply> => ({ status: response.status, body: await response.text() });

/** UniNote's own server. Only a development build can be pointed at a pretend one. */
export const siteAddress = () => (app.isPackaged ? undefined : process.env.UNINOTE_SITE_URL) ?? 'https://uninote.cashroy.uk';

/** Asks our server as the person who is signed in. */
export async function askSite(google: ReturnType<typeof registerGoogle>, path: string, body: string, signal: AbortSignal): Promise<DesktopReply> {
  for (let fresh = false; ; fresh = true) {
    const who = await google.idToken(fresh);
    if (!who.ok) return who.reason === 'signed-out' ? reply(401, { error: 'signed_out' }) : reply(who.reason === 'offline' ? 0 : 503);
    const answered = await send(`${siteAddress()}/api/${path}`, { method: 'POST', headers: { Authorization: `Bearer ${who.token}`, 'Content-Type': 'application/json' }, body, signal }).then(read);
    // Once more with a new token, in case this computer's clock is off.
    if (answered.status !== 401 || fresh) return answered;
  }
}

export function registerAi(page: Page, google: ReturnType<typeof registerGoogle>) {
  // Only a development build can be pointed at pretend services.
  const { UNINOTE_FAKE_GEMINI_URL, UNINOTE_FAKE_CLAUDE_URL } = app.isPackaged ? ({} as NodeJS.ProcessEnv) : process.env;
  const gemini = UNINOTE_FAKE_GEMINI_URL ?? GEMINI;
  const keys = new Keys((name) => new Secret(name));
  const running = new Map<string, AbortController>();

  async function askGemini(body: string, signal: AbortSignal, library: unknown): Promise<DesktopReply> {
    const key = await keys.read(library, 'gemini');
    if (!key) return reply(401, { error: { message: 'API key missing' } });
    const { model, system_instruction, input, generation_config, response_format } = JSON.parse(body) as Record<string, unknown>;
    if (typeof model !== 'string' || !/^gemini-[\w.-]{1,60}$/.test(model)) return reply(400);
    return send(`${gemini}/interactions`, {
      method: 'POST', headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' }, signal,
      body: JSON.stringify({ model, store: false, system_instruction, input, generation_config, response_format }),
    }).then(read);
  }

  const actions: Record<string, (body: string, signal: AbortSignal, library: unknown) => Promise<DesktopReply>> = {
    'free-status': (_body, signal) => askSite(google, 'ai/status', '{}', signal),
    'free-generate': (body, signal) => askSite(google, 'ai/generate', body, signal),
    'gemini-generate': askGemini,
    'claude-generate': async (body, signal, library) => {
      const key = await keys.read(library, 'claude');
      const ask = readAsk(JSON.parse(body));
      if (!key) return reply(401, { error: 'authentication_error' });
      return ask ? askClaude(key, ask, send, signal, UNINOTE_FAKE_CLAUDE_URL) : reply(400, { error: 'invalid_request_error' });
    },
  };

  answer(page, 'ai:send', async (library, id, action, body) => {
    keys.name(library, 'gemini');
    if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id) || running.has(id)) return reply(400);
    if (typeof action !== 'string' || !Object.hasOwn(actions, action) || typeof body !== 'string') return reply(400);
    if (body.length > MAX_BODY) return reply(413, { error: 'too_long' });
    const stop = new AbortController();
    running.set(id, stop);
    try {
      return await actions[action]!(body, stop.signal, library);
    } catch {
      // The computer has a connection but this place cannot be reached: say it is busy, not that they are offline.
      return reply(!stop.signal.aborted && net.isOnline() ? 503 : 0);
    } finally {
      running.delete(id);
    }
  });
  answer(page, 'ai:stop', (id) => void (typeof id === 'string' && running.get(id)?.abort()));

  answer(page, 'ai:save-key', async (library, owner, key) => {
    keys.name(library, owner);
    const claude = owner === 'claude';
    if (typeof key !== 'string' || !KEY.test(key)) return reply(401, { error: claude ? 'authentication_error' : { message: 'API key not valid' } });
    let tried = reply(0);
    await keys.save(library, owner, key, async () => {
      tried = claude
        ? await testClaudeKey(key, send, UNINOTE_FAKE_CLAUDE_URL)
        : await send(`${gemini}/models?pageSize=1`, { headers: { 'x-goog-api-key': key } }).then(read).catch(() => reply(net.isOnline() ? 503 : 0));
      return tried.status === 200;
    });
    return tried;
  });
  answer(page, 'ai:has-key', async (library, owner) => ((await keys.read(library, owner)) ? ((await canKeep()) ? 'kept' : 'session') : null));
  answer(page, 'ai:remove-key', (library, owner) => keys.remove(library, owner));
}
