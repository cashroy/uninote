import type { DesktopKeyOwner, DesktopReply } from '@uninote/core';
import { app, net } from 'electron';
import { askClaude, readAsk, testClaudeKey } from './claude';
import type { registerGoogle } from './google';
import { answer, type Page } from './ipc';
import { canKeep, Secret } from './secrets';

/**
 * AI for the desktop app. The page says which of a few fixed things it wants. The addresses, the sign-in and the
 * student's own keys stay here, so a page that was tricked still could not read a key or send it anywhere else.
 * Nothing that is sent or answered may be logged.
 */
const SITE = 'https://uninote.cashroy.uk';
const GEMINI = 'https://generativelanguage.googleapis.com/v1beta';
/** Enough for ten minutes of sound. */
const MAX_BODY = 24_000_000;
const KEY = /^[\w.-]{20,300}$/;

const reply = (status: number, body: object = {}): DesktopReply => ({ status, body: JSON.stringify(body) });

/** Without cookies, and never on to another address, where a key could follow. */
const send = ((address: string | URL | Request, init: RequestInit = {}) =>
  net.fetch(address as string, { ...init, credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer' } as RequestInit)) as typeof fetch;

export function registerAi(page: Page, google: ReturnType<typeof registerGoogle>) {
  // Only a development build can be pointed at pretend services.
  const { UNINOTE_SITE_URL, UNINOTE_FAKE_GEMINI_URL, UNINOTE_FAKE_CLAUDE_URL } = app.isPackaged ? ({} as NodeJS.ProcessEnv) : process.env;
  const site = UNINOTE_SITE_URL ?? SITE;
  const gemini = UNINOTE_FAKE_GEMINI_URL ?? GEMINI;
  const keys: Record<DesktopKeyOwner, Secret> = { gemini: new Secret('gemini-key'), claude: new Secret('claude-key') };
  const running = new Map<string, AbortController>();

  const read = async (response: Response): Promise<DesktopReply> => ({ status: response.status, body: await response.text() });

  async function free(path: 'status' | 'generate', body: string, signal: AbortSignal): Promise<DesktopReply> {
    for (let fresh = false; ; fresh = true) {
      const who = await google.idToken(fresh);
      if (!who.ok) return who.reason === 'signed-out' ? reply(401, { error: 'signed_out' }) : reply(who.reason === 'offline' ? 0 : 503);
      const answered = await send(`${site}/api/ai/${path}`, { method: 'POST', headers: { Authorization: `Bearer ${who.token}`, 'Content-Type': 'application/json' }, body, signal }).then(read);
      // Once more with a new token, in case this computer's clock is off.
      if (answered.status !== 401 || fresh) return answered;
    }
  }

  async function askGemini(body: string, signal: AbortSignal): Promise<DesktopReply> {
    const key = await keys.gemini.read();
    if (!key) return reply(401, { error: { message: 'API key missing' } });
    const { model, system_instruction, input, generation_config, response_format } = JSON.parse(body) as Record<string, unknown>;
    if (typeof model !== 'string' || !/^gemini-[\w.-]{1,60}$/.test(model)) return reply(400);
    return send(`${gemini}/interactions`, {
      method: 'POST', headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' }, signal,
      body: JSON.stringify({ model, store: false, system_instruction, input, generation_config, response_format }),
    }).then(read);
  }

  const actions: Record<string, (body: string, signal: AbortSignal) => Promise<DesktopReply>> = {
    'free-status': (_body, signal) => free('status', '{}', signal),
    'free-generate': (body, signal) => free('generate', body, signal),
    'gemini-generate': askGemini,
    'claude-generate': async (body, signal) => {
      const key = await keys.claude.read();
      const ask = readAsk(JSON.parse(body));
      if (!key) return reply(401, { error: 'authentication_error' });
      return ask ? askClaude(key, ask, send, signal, UNINOTE_FAKE_CLAUDE_URL) : reply(400, { error: 'invalid_request_error' });
    },
  };

  answer(page, 'ai:send', async (id, action, body) => {
    if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id) || running.has(id)) return reply(400);
    if (typeof action !== 'string' || !Object.hasOwn(actions, action) || typeof body !== 'string') return reply(400);
    if (body.length > MAX_BODY) return reply(413, { error: 'too_long' });
    const stop = new AbortController();
    running.set(id, stop);
    try {
      return await actions[action]!(body, stop.signal);
    } catch {
      // The computer has a connection but this place cannot be reached: say it is busy, not that they are offline.
      return reply(!stop.signal.aborted && net.isOnline() ? 503 : 0);
    } finally {
      running.delete(id);
    }
  });
  answer(page, 'ai:stop', (id) => void (typeof id === 'string' && running.get(id)?.abort()));

  const owner = (value: unknown): DesktopKeyOwner => {
    if (value !== 'gemini' && value !== 'claude') throw new Error('Not allowed');
    return value;
  };
  answer(page, 'ai:save-key', async (who, key) => {
    const whose = owner(who);
    if (typeof key !== 'string' || !KEY.test(key)) return reply(401, { error: whose === 'claude' ? 'authentication_error' : { message: 'API key not valid' } });
    const tried = whose === 'claude'
      ? await testClaudeKey(key, send, UNINOTE_FAKE_CLAUDE_URL)
      : await send(`${gemini}/models?pageSize=1`, { headers: { 'x-goog-api-key': key } }).then(read).catch(() => reply(net.isOnline() ? 503 : 0));
    if (tried.status === 200) await keys[whose].save(key);
    return tried;
  });
  answer(page, 'ai:has-key', async (who) => ((await keys[owner(who)].read()) ? ((await canKeep()) ? 'kept' : 'session') : null));
  answer(page, 'ai:remove-key', async (who) => void (await keys[owner(who)].save(null)));
}
