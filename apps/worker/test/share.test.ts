import type { Shared, SharedNote } from '@uninote/core/share';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pretendAllowance } from '../dev/allowance.mjs';
import { pretendShares } from '../dev/shares.mjs';
import { AiAllowance } from '../src/ai/allowance';
import { readKeys, seal } from '../src/auth/seal';
import app from '../src/index';
import { codeFor, nameOf } from '../src/share';

const SITE = 'http://localhost:5182';
const AUTH_KEYS = `k1:${btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))}`;
const HEADERS: Record<string, string> = { Origin: SITE, 'X-UniNote': '1', 'Sec-Fetch-Site': 'same-origin' };
const DAY = 86_400_000;
const NOTE: SharedNote = { kind: 'note', title: 'Osmosis', body: 'Water moves.' };

let shares: ReturnType<typeof pretendShares>;
let env: Record<string, unknown>;
let logged: string[];
/** Each test asks from its own address, since the count for one address is kept in memory. */
let address = 0;
beforeEach(() => {
  shares = pretendShares();
  env = { AUTH_KEYS, SHARES: shares, AI_ALLOWANCE: pretendAllowance(AiAllowance) };
  address++;
  logged = [];
  for (const how of ['log', 'error', 'warn', 'info', 'debug'] as const) vi.spyOn(console, how).mockImplementation((...a) => void logged.push(a.join(' ')));
});
afterEach(() => {
  expect(logged).toEqual([]);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

interface Reply { error?: string; code: string; key: string; expiresAt: number; resetsAt?: number; copy: Shared; ended?: boolean }
async function post(path: 'create' | 'open' | 'end', body: unknown, { person = 'alex', headers = HEADERS, from = `10.0.0.${address}` } = {}) {
  const cookie: Record<string, string> = person ? { Cookie: `uninote-session=${await seal({ refreshToken: 'fake', account: { id: person, email: `${person}@example.com` } }, 'session', await readKeys(AUTH_KEYS))}` } : {};
  const response = await app.request(`${SITE}/api/share/${path}`, { method: 'POST', headers: { ...headers, ...cookie, 'CF-Connecting-IP': from }, body: typeof body === 'string' ? body : JSON.stringify(body) }, env as never);
  return { status: response.status, headers: response.headers, body: await response.json<Reply>() };
}
const create = (copy: unknown = NOTE, person = 'alex') => post('create', { copy }, { person, from: `person-${person}-${address}` });
const nobody = { person: '' };

describe('sharing by link', () => {
  it('keeps a copy that anyone with the code can open, for 90 days', async () => {
    const made = await create();
    expect(made.status).toBe(200);
    expect(made.body.expiresAt / DAY).toBeCloseTo(Date.now() / DAY + 90, 2);
    const opened = await post('open', { code: made.body.code }, nobody);
    expect(opened.body).toEqual({ copy: NOTE, expiresAt: made.body.expiresAt });
    expect(opened.headers.get('cache-control')).toBe('no-store');
    expect(opened.headers.get('referrer-policy')).toBe('no-referrer');
    vi.useFakeTimers({ now: Date.now() + 91 * DAY });
    expect(await post('open', { code: made.body.code }, nobody)).toMatchObject({ status: 404, body: { error: 'not_found' } });
  });
  it('is ended with the key, by nobody who only has the link', async () => {
    const { code, key } = (await create()).body;
    expect((await post('end', { key: code })).body).toEqual({ error: 'not_valid' });
    expect((await post('end', { key: 'a'.repeat(43) })).body).toEqual({ ended: true });
    expect((await post('open', { code })).status).toBe(200);
    expect((await post('end', { key }, nobody)).body).toEqual({ ended: true });
    expect((await post('open', { code })).status).toBe(404);
    expect((await post('end', { key })).body).toEqual({ ended: true });
    expect(await codeFor(key)).toBe(code);
  });
  it('stores nothing that opens a link or says who made it', async () => {
    const { code, key } = (await create()).body;
    const stored = JSON.stringify([...shares.kept]);
    expect(stored).not.toContain(code);
    expect(stored).not.toContain(key);
    expect(stored).not.toMatch(/alex/);
  });
  it('can be found by the owner, who has only the link', async () => {
    const { code } = (await create()).body;
    // The Worker's types have no Node in them, so it is named this way.
    const { execFileSync } = (await import('node:child_process' as string)) as { execFileSync: (file: string, args: string[]) => { toString(): string } };
    expect(execFileSync('node', ['tools/share-key.mjs', `https://uninote.cashroy.uk/app/shared#${code}`]).toString()).toContain(`"${await nameOf(code)}"`);
    expect([...shares.kept.keys()]).toEqual([await nameOf(code)]);
  });
  it('takes only what can be shared, whatever is sent', async () => {
    const { body } = await create({ ...NOTE, body: 'See https://moodle.example.edu/x?token=abc', grade: 'A+', files: ['x'] });
    const { copy } = (await post('open', { code: body.code })).body;
    expect(copy).toEqual({ kind: 'note', title: 'Osmosis', body: 'See [link removed]' });
  });
  it('refuses what is not a copy, or too large', async () => {
    for (const bad of ['not json', {}, { copy: null }, { copy: { kind: 'file' } }, { copy: { ...NOTE, title: 5 } }]) expect((await post('create', bad)).body).toEqual({ error: 'not_valid' });
    expect((await create({ ...NOTE, body: 'a'.repeat(1_100_000) })).status).toBe(413);
    expect((await create({ ...NOTE, body: 'é'.repeat(499_990) })).status).toBe(413);
    expect((await create({ ...NOTE, body: 'a'.repeat(990_000) })).status).toBe(200);
    expect(shares.kept.size).toBe(1);
  });
  it('gives nothing away about codes that do not exist', async () => {
    for (const code of ['', 'a'.repeat(22), '../../x', 5, null]) expect(await post('open', { code })).toMatchObject({ status: 404, body: { error: 'not_found' } });
  });
});

describe('who may share', () => {
  it('needs a sign-in to make a link', async () => {
    expect(await post('create', { copy: NOTE }, nobody)).toMatchObject({ status: 401, body: { error: 'signed_out' } });
  });
  it('is only for our own pages and the desktop app', async () => {
    const evil = { 'X-UniNote': '1', Origin: 'https://evil.example' };
    for (const path of ['create', 'open', 'end'] as const) {
      expect((await post(path, {}, { headers: evil })).body).toEqual({ error: 'wrong_origin' });
      expect((await post(path, {}, { headers: { Origin: SITE } })).body).toEqual({ error: 'wrong_origin' });
      expect((await post(path, {}, { headers: {} })).body).toEqual({ error: 'wrong_origin' });
      expect((await post(path, {}, { headers: { 'X-UniNote': '1', 'Sec-Fetch-Site': 'cross-site' } })).body).toEqual({ error: 'wrong_origin' });
    }
    const { code } = (await create()).body;
    expect((await post('open', { code }, { person: '', headers: { 'X-UniNote': '1' } })).status).toBe(200);
  });
  it('does not take a cookie from a request without an origin', async () => {
    expect((await post('create', { copy: NOTE }, { headers: { 'X-UniNote': '1' } })).status).toBe(403);
  });
  it.each(['SHARES', 'AI_ALLOWANCE', 'AUTH_KEYS'])('makes no links without %s', async (name) => {
    env[name] = undefined;
    expect(await post('create', { copy: NOTE })).toMatchObject({ status: 503, body: { error: 'not_set_up' } });
  });
  it('can be turned off, and old links still open', async () => {
    const { code } = (await create()).body;
    env.SHARE_OFF = '1';
    expect((await create()).body).toEqual({ error: 'not_set_up' });
    expect((await post('open', { code })).status).toBe(200);
  });
});

describe('the limits', () => {
  it('lets one person make 20 links a day', async () => {
    for (let i = 0; i < 20; i++) expect((await create()).status).toBe(200);
    const no = await create();
    expect(no.status).toBe(429);
    expect(no.body.error).toBe('person_limit');
    expect(no.body.resetsAt! % DAY).toBe(0);
    expect((await create(NOTE, 'sam')).status).toBe(200);
    vi.useFakeTimers({ now: Date.now() + DAY });
    expect((await create()).status).toBe(200);
  });
  it('counts large copies as more, and stops everyone before the free space or writes are gone', async () => {
    const large = { ...NOTE, body: 'a'.repeat(990_000) };
    expect((await create(large, 'p0')).status).toBe(200);
    expect((await create(large, 'p0')).status).toBe(200);
    expect((await create(large, 'p0')).body.error).toBe('person_limit');
    let made = 2;
    for (let i = 1; i < 20 && (await create(large, `p${i}`)).status === 200; i++) made++;
    expect(made).toBe(10);
    expect((await create(large, 'last')).body.error).toBe('everyone_limit');
  });
  it('never writes more than 900 times a day', async () => {
    const names = Array.from({ length: 50 }, (_, i) => `q${i}`);
    let made = 0;
    for (const name of names) for (let i = 0; i < 20; i++) if ((await post('create', { copy: NOTE }, { person: name, from: name + address })).status === 200) made++;
    expect(made).toBeLessThanOrEqual(900);
    expect(made).toBeGreaterThan(890);
  }, 60_000);
  it('gives the turn back when it could not be kept', async () => {
    const put = vi.spyOn(shares, 'put').mockRejectedValue(new Error('KV PUT failed: 500 share:abc'));
    for (let i = 0; i < 25; i++) expect(await create()).toMatchObject({ status: 503, body: { error: 'failed' } });
    put.mockRejectedValue(new Error('KV put() limit exceeded for the day.'));
    expect((await create()).body.error).toBe('everyone_limit');
    put.mockRestore();
    expect((await create()).status).toBe(200);
  });
  it('slows down someone who asks again and again', async () => {
    let refused = 0;
    for (let i = 0; i < 60; i++) if ((await post('open', { code: 'a'.repeat(22) })).status === 429) refused++;
    expect(refused).toBe(20);
    env.SHARE_LIMIT = { limit: async () => ({ success: false }) };
    expect((await post('open', { code: 'a'.repeat(22) }, { from: 'someone-else' })).body).toEqual({ error: 'too_many' });
  });
});
