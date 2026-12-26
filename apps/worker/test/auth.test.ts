import { FakeGoogle } from '@uninote/sync/fake';
import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sameSiteOnly, whoIsAsking } from '../src/auth';
import type { App } from '../src/env';
import app from '../src/index';

const SITE = 'http://localhost:5182';
const key = (name: string) => `${name}:${btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))}`;
let now: number;
let google: FakeGoogle;
let env: Record<string, unknown>;
let jar: Map<string, string>;
let logged: string[];

beforeEach(() => {
  now = Date.now();
  google = new FakeGoogle({ baseUrl: `${SITE}/fake-google`, now: () => now });
  env = { GOOGLE_CLIENT_ID: 'fake-web-client', GOOGLE_CLIENT_SECRET: 'fake-web-secret', AUTH_KEYS: key('k1'), FAKE_GOOGLE_URL: `${SITE}/fake-google` };
  jar = new Map();
  logged = [];
  vi.stubGlobal('fetch', google.fetch);
  for (const how of ['error', 'warn', 'info', 'debug'] as const) vi.spyOn(console, how).mockImplementation((...a) => void logged.push(a.join(' ')));
});
afterEach(() => {
  // Whatever a test did, nothing personal or secret may have been logged.
  expect(logged.join('\n')).not.toMatch(/alex|@|fake-(rt|at|code)|state=|code=/);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const HEADERS = { Origin: SITE, 'X-UniNote': '1', 'Sec-Fetch-Site': 'same-origin' };

async function call(path: string, init: RequestInit = {}, base = SITE): Promise<Response> {
  const headers = new Headers(init.headers);
  if (jar.size) headers.set('Cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
  const response = await app.request(path.startsWith('http') ? path : `${base}${path}`, { ...init, headers }, env as never);
  for (const cookie of response.headers.getSetCookie()) {
    const [, name, value] = /^([^=]+)=([^;]*)/.exec(cookie)!;
    if (/max-age=0/i.test(cookie)) jar.delete(name!);
    else jar.set(name!, value!);
  }
  return response;
}
const post = (path: string, body?: object, headers: Record<string, string> = HEADERS) =>
  call(`/api/auth/${path}`, { method: 'POST', headers, ...(body ? { body: JSON.stringify(body) } : {}) });

/** Presses the button, fills in Google's page and comes back. Returns where the student ends up. */
async function signIn({ email = 'alex@example.com', drive = true, go = 'yes' } = {}) {
  const { address } = await (await post('start')).json<{ address: string }>();
  const form = new URLSearchParams({ email, go, ...(drive ? { drive: 'on' } : {}) });
  const back = await google.handle(new Request(address, { method: 'POST', body: form }));
  const response = await call(back.headers.get('Location')!);
  return { address: new URL(address), landed: response.headers.get('Location'), response };
}

describe('signing in on the web', () => {
  it('asks Google for exactly the agreed scopes, with PKCE and state', async () => {
    const { address, landed, response } = await signIn();
    expect(address.searchParams.get('scope')).toBe(
      'openid email profile https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive.appdata',
    );
    expect(address.searchParams.get('code_challenge_method')).toBe('S256');
    expect(address.searchParams.get('access_type')).toBe('offline');
    expect(address.searchParams.get('redirect_uri')).toBe(`${SITE}/api/auth/callback`);
    expect(landed).toBe(`${SITE}/app/settings?signin=ok#account`);
    const cookie = response.headers.getSetCookie().find((c) => c.startsWith('uninote-session='))!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Path=\/api(;|$)/);
    expect(cookie).not.toMatch(/fake-rt|alex/);
  });

  it('marks cookies Secure on a real site, and ignores the pretend Google there', async () => {
    const site = 'https://uninote.cashroy.uk';
    const response = await call('/api/auth/start', { method: 'POST', headers: { ...HEADERS, Origin: site } }, site);
    expect(response.headers.getSetCookie()[0]).toMatch(/^__Secure-uninote-start=.*Secure/);
    expect((await response.json<{ address: string }>()).address).toMatch(/^https:\/\/accounts\.google\.com\//);
  });

  it('gives the page an access token and never the refresh token', async () => {
    await signIn();
    const response = await post('token');
    const text = await response.text();
    expect(text).not.toContain('fake-rt');
    expect(JSON.parse(text)).toMatchObject({ account: { id: google.user('alex@example.com').id, email: 'alex@example.com' }, token: expect.stringMatching(/^fake-at/) });
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('says when Drive was left unticked, and hands back what was given', async () => {
    const { landed } = await signIn({ drive: false });
    expect(landed).toContain('signin=drive');
    expect(jar.has('uninote-session')).toBe(false);
  });

  it('handles changing your mind on Google’s page', async () => {
    expect((await signIn({ go: 'no' })).landed).toContain('signin=cancelled');
    expect((await post('token')).status).toBe(401);
  });

  it('says so when no Google client is set up', async () => {
    env = {};
    expect((await post('start')).status).toBe(503);
    expect((await post('token')).status).toBe(503);
    expect((await post('sign-out')).status).toBe(200);
  });
});

describe('keeping others out', () => {
  it.each([
    ['another site', { ...HEADERS, Origin: 'https://evil.example' }],
    ['a form, which cannot add the header', { Origin: SITE }],
    ['no origin at all', { 'X-UniNote': '1' }],
    ['a sibling site', { ...HEADERS, 'Sec-Fetch-Site': 'same-site' }],
  ])('refuses requests from %s', async (_name, headers) => {
    await signIn();
    for (const path of ['start', 'token', 'sign-out']) expect((await post(path, undefined, headers as Record<string, string>)).status).toBe(403);
    expect((await post('token')).status).toBe(200);
  });

  it('does not let a link sign someone in to another account', async () => {
    const { address } = await (await post('start')).json<{ address: string }>();
    const back = await google.handle(new Request(address, { method: 'POST', body: new URLSearchParams({ email: 'mallory@example.com', go: 'yes', drive: 'on' }) }));
    // The victim opens the attacker's link, in a browser that never started a sign-in, or started its own.
    jar.clear();
    expect((await call(back.headers.get('Location')!)).headers.get('Location')).toContain('signin=expired');
    await post('start');
    expect((await call(back.headers.get('Location')!)).headers.get('Location')).toContain('signin=expired');
    expect(jar.has('uninote-session')).toBe(false);
  });

  it('works once per sign-in', async () => {
    const { address } = await (await post('start')).json<{ address: string }>();
    const back = await google.handle(new Request(address, { method: 'POST', body: new URLSearchParams({ email: 'alex@example.com', go: 'yes', drive: 'on' }) }));
    const start = jar.get('uninote-start')!;
    await call(back.headers.get('Location')!);
    jar.clear();
    jar.set('uninote-start', start);
    expect((await call(back.headers.get('Location')!)).headers.get('Location')).toContain('signin=failed');
  });

  it('refuses a changed cookie, and one made for another job', async () => {
    await signIn();
    const good = jar.get('uninote-session')!;
    jar.set('uninote-session', `${good.slice(0, -3)}AAA`);
    expect((await post('token')).status).toBe(401);
    await post('start');
    jar.set('uninote-session', jar.get('uninote-start')!);
    expect((await post('token')).status).toBe(401);
  });
});

describe('staying signed in', () => {
  it('moves to a new key without signing anyone out', async () => {
    await signIn();
    const before = jar.get('uninote-session')!;
    env.AUTH_KEYS = `${key('k2')},${env.AUTH_KEYS as string}`;
    expect((await post('token')).status).toBe(200);
    expect(before).toMatch(/^k1\./);
    expect(jar.get('uninote-session')).toMatch(/^k2\./);
    env.AUTH_KEYS = (env.AUTH_KEYS as string).split(',')[0];
    expect((await post('token')).status).toBe(200);
    env.AUTH_KEYS = key('k3');
    expect((await post('token')).status).toBe(401);
  });

  it('notices the end of a 7-day test sign-in, and access removed at Google', async () => {
    await signIn();
    now += 6 * 24 * 3600_000;
    expect((await post('token')).status).toBe(200);
    now += 2 * 24 * 3600_000;
    const ended = await post('token');
    expect([ended.status, await ended.json()]).toEqual([401, { error: 'signed_out' }]);
    expect(jar.size).toBe(0);
    now = Date.now();
    await signIn();
    google.revokeAll('alex@example.com');
    expect((await post('token')).status).toBe(401);
  });

  it('keeps the cookie when Google is only having trouble', async () => {
    await signIn();
    google.fault = () => ({ kind: 'error', status: 503, reason: 'backendError' });
    expect((await post('token')).status).toBe(502);
    google.fault = () => ({ kind: 'cut', when: 'before' });
    expect((await post('token')).status).toBe(502);
    google.fault = undefined;
    expect((await post('token')).status).toBe(200);
  });

  it('signs out here and at Google, even when Google cannot be reached', async () => {
    await signIn();
    const old = jar.get('uninote-session')!;
    expect(await (await post('sign-out')).json()).toEqual({ revoked: true });
    expect(jar.size).toBe(0);
    jar.set('uninote-session', old);
    expect((await post('token')).status).toBe(401);
    await signIn();
    google.fault = () => ({ kind: 'cut', when: 'before' });
    expect(await (await post('sign-out')).json()).toEqual({ revoked: false });
    expect(jar.size).toBe(0);
  });

  it('can leave this browser without ending access on other devices', async () => {
    await signIn();
    const other = jar.get('uninote-session')!;
    expect(await (await post('sign-out', { revoke: false })).json()).toEqual({ revoked: false });
    expect(jar.size).toBe(0);
    jar.set('uninote-session', other);
    expect((await post('token')).status).toBe(200);
  });
});

describe('for other parts of the Worker', () => {
  it('says who is asking', async () => {
    const other = new Hono<App>().get('/me', async (c) => c.json({ who: await whoIsAsking(c), ours: sameSiteOnly(c) }));
    const ask = async () => (await other.request(`${SITE}/me`, { headers: { ...HEADERS, Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') } }, env as never)).json();
    expect(await ask()).toEqual({ who: null, ours: true });
    await signIn();
    expect(await ask()).toEqual({ who: { id: google.user('alex@example.com').id }, ours: true });
  });
});
