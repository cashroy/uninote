import { FakeGoogle } from '@uninote/sync/fake';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pretendAllowance } from '../dev/allowance.mjs';
import { AiAllowance } from '../src/ai/allowance';
import { readKeys, seal } from '../src/auth/seal';
import app from '../src/index';

const SITE = 'http://localhost:5182';
const DESKTOP = 'fake-desktop-client';
const AUTH_KEYS = `k1:${btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))}`;
const run = vi.fn(async () => ({ choices: [{ message: { content: 'A summary.' } }], usage: { prompt_tokens: 100, completion_tokens: 10 } }));
let google: FakeGoogle;
let env: Record<string, unknown>;
let site = 0;
let logged: string[];

beforeEach(() => {
  // A new address each time, because the Worker remembers the keys of the last one.
  const baseUrl = `${SITE}/fake-google-${++site}`;
  google = new FakeGoogle({ baseUrl });
  env = { AUTH_KEYS, AI: { run }, AI_ALLOWANCE: pretendAllowance(AiAllowance), GOOGLE_DESKTOP_CLIENT_ID: DESKTOP, FAKE_GOOGLE_URL: baseUrl };
  run.mockClear();
  logged = [];
  vi.stubGlobal('fetch', vi.fn(google.fetch));
  for (const how of ['log', 'error', 'warn', 'info', 'debug'] as const) vi.spyOn(console, how).mockImplementation((...a) => void logged.push(a.join(' ')));
});
afterEach(() => {
  expect(logged.join('\n')).not.toMatch(/alex|eyJ|@/i);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const token = (more: object = {}, client = DESKTOP) => google.idToken({ user: 'alex@example.com', client }, undefined, more);
const ask = async (bearer: string | null, headers: Record<string, string> = {}, path = 'generate') => {
  const response = await app.request(`${SITE}/api/ai/${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(bearer === null ? {} : { Authorization: `Bearer ${bearer}` }), ...headers },
    body: JSON.stringify({ task: 'summary', input: { request: '', passages: [{ title: 'Week 1', page: 1, text: 'Osmosis.' }] } }),
  }, env as never);
  return { status: response.status, body: await response.json<{ text?: string; error?: string; allowance?: { left: number } }>(), headers: response.headers };
};

describe('the desktop app using the built-in AI', () => {
  it('is let in with a token that Google signed for it, and shares one allowance with the web', async () => {
    const answered = await ask(await token());
    expect(answered).toMatchObject({ status: 200, body: { text: 'A summary.' } });
    const cookie = `uninote-session=${await seal({ refreshToken: 'fake', account: { id: google.user('alex@example.com').id, email: 'x' } }, 'session', await readKeys(AUTH_KEYS))}`;
    const web = await app.request(`${SITE}/api/ai/status`, { method: 'POST', headers: { Origin: SITE, 'X-UniNote': '1', Cookie: cookie }, body: '{}' }, env as never);
    expect((await web.json<{ allowance: { left: number } }>()).allowance.left).toBe(answered.body.allowance!.left);
  });
  it.each([
    ['for the web app', () => token({}, 'fake-web-client')],
    ['for someone else’s app', () => token({ aud: 'other' })],
    ['that has run out', () => token({ exp: Math.floor(Date.now() / 1000) - 5 })],
    ['from the future', () => token({ iat: Math.floor(Date.now() / 1000) + 4000, exp: Math.floor(Date.now() / 1000) + 8000 })],
    ['not from Google', () => token({ iss: 'https://evil.example' })],
    ['without a person', () => token({ sub: '' })],
    ['changed afterwards', async () => {
      const [head, , signature] = (await token()).split('.');
      const claims = JSON.parse(atob((await token()).split('.')[1]!.replaceAll('-', '+').replaceAll('_', '/'))) as object;
      return `${head}.${btoa(JSON.stringify({ ...claims, sub: 'someone-else' })).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')}.${signature}`;
    }],
    ['signed by nobody', async () => `${btoa('{"alg":"none","kid":"fake-key"}').replaceAll('=', '')}.${(await token()).split('.')[1]}.`],
    ['signed by another Google', () => new FakeGoogle({ baseUrl: SITE }).idToken({ user: 'alex@example.com', client: DESKTOP })],
    ['that is nonsense', async () => 'a.b.c'],
  ])('turns away a token %s', async (_what, make) => {
    expect(await ask(await make())).toMatchObject({ status: 401, body: { error: 'signed_out' } });
    expect(run).not.toHaveBeenCalled();
  });
  it('never lets the cookie in on the back of a bad token, or a web page on the back of a good one', async () => {
    const cookie = `uninote-session=${await seal({ refreshToken: 'fake', account: { id: 'x', email: 'x' } }, 'session', await readKeys(AUTH_KEYS))}`;
    expect((await ask('nope', { Cookie: cookie })).status).toBe(401);
    expect((await ask('nope', { Cookie: cookie, Origin: SITE, 'X-UniNote': '1' })).status).toBe(401);
    expect((await ask(null, { Cookie: cookie })).status).toBe(403);
    const other = await ask(await token(), { Origin: 'https://evil.example' });
    expect(other.status).toBe(403);
    expect(other.headers.get('access-control-allow-origin')).toBeNull();
    expect(run).not.toHaveBeenCalled();
  });
  it('is off until the owner sets it up, and never trusts the pretend Google on a real site', async () => {
    env.GOOGLE_DESKTOP_CLIENT_ID = undefined;
    expect((await ask(await token())).status).toBe(401);
    env = { ...env, GOOGLE_DESKTOP_CLIENT_ID: DESKTOP, PUBLIC_ORIGIN: 'https://uninote.example' };
    vi.mocked(fetch).mockImplementation(async () => Response.json({ keys: [] }));
    expect((await ask(await token())).status).toBe(401);
    expect(vi.mocked(fetch).mock.calls.map(([to]) => String(to))).toEqual(['https://www.googleapis.com/oauth2/v3/certs']);
  });
  it('does not ask Google again for every made-up key', async () => {
    await ask(await token());
    const forged = `${btoa('{"alg":"RS256","kid":"made-up"}').replaceAll('=', '')}.${(await token()).split('.').slice(1).join('.')}`;
    for (let i = 0; i < 5; i++) expect((await ask(forged)).status).toBe(401);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
