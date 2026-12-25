import { isShareCode, isShareKey, MAX_SHARE_BYTES, readShared, SHARE_DAYS, sharedBytes, type ShareProblem } from '@uninote/core/share';
import { type Context, Hono } from 'hono';
import { countIn, dailyName } from '../ai/allowance';
import type { Held, Limits } from '../ai/ledger';
import { fromDesktop, sameSiteOnly, whoIsAsking } from '../auth';
import { randomText } from '../auth/seal';
import { readBody } from '../body';
import type { App } from '../env';
import { Allowance } from '../ics/limit';

/**
 * Sharing by link. Served under /api/share.
 *
 * Who may do what, with no list of users anywhere:
 *  - Making a link needs a Google sign-in, because everyone shares 1,000 writes a day. It is only counted, never kept.
 *  - Opening one needs its code. The code comes in the body, and after the # in the link, so that no log has it.
 *  - Ending one needs its key, which only the maker was given. The code is worked out from the key, and not the other
 *    way round, so having the link does not let anyone end it.
 *
 * Nothing here may log a code, a key or anything that was shared. The name a copy is kept under is worked out from the
 * code too, so a list of what is stored does not open anything.
 */
export const share = new Hono<App>();
type C = Context<App>;

/** What the free plan allows, with room to spare: 1,000 writes a day, and 1 GB kept, which 90 days of this stay under. */
const LINKS_A_DAY = 900;
const BYTES_A_DAY = 10_000_000;
const LINKS_EACH = 20;
const LIMITS: Limits = { person: LINKS_EACH, total: BYTES_A_DAY, running: 2 };
/** A copy counts as one link, or more when it is large, so that nobody can use up everyone's space. */
const shareOfPerson = (bytes: number) => Math.ceil(bytes / 100_000);
const shareOfAll = (bytes: number) => Math.max(bytes, Math.ceil(BYTES_A_DAY / LINKS_A_DAY));

const STATUS: Record<ShareProblem, 400 | 401 | 403 | 404 | 413 | 429 | 503> = {
  wrong_origin: 403, signed_out: 401, not_set_up: 503, not_valid: 400, too_large: 413, too_many: 429, person_limit: 429, everyone_limit: 429, not_found: 404, failed: 503,
};
const refuse = (c: C, error: ShareProblem, more: object = {}) => c.json({ error, ...more }, STATUS[error]);

const digest = async (text: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
/** The code for a key. 22 letters of 64 kinds is 132 bits. */
export const codeFor = async (key: string): Promise<string> =>
  btoa(String.fromCharCode(...(await digest(`uninote-share|${key}`)))).replaceAll('+', '-').replaceAll('/', '_').slice(0, 22);
/** Where a copy is kept. tools/share-key.mjs works it out too, for taking down a bad one. */
export const nameOf = async (code: string): Promise<string> =>
  `share:${[...(await digest(`uninote-kept|${code}`))].map((b) => b.toString(16).padStart(2, '0')).join('')}`;

const allowance = new Allowance({ each: 40, all: 2000, seconds: 60 });
async function mayAsk(c: C): Promise<boolean> {
  const who = c.req.header('CF-Connecting-IP') ?? 'local';
  if (!allowance.take(who)) return false;
  return c.env.SHARE_LIMIT ? (await c.env.SHARE_LIMIT.limit({ key: who })).success : true;
}

share.use('*', async (c, next) => {
  c.header('Referrer-Policy', 'no-referrer');
  // The desktop app sends no `Origin`. A page on another site cannot leave it out, or add the header without asking us first.
  const desktop = fromDesktop(c) || (c.req.header('Origin') === undefined && c.req.header('X-UniNote') === '1' && c.req.header('Sec-Fetch-Site') !== 'cross-site');
  if (!sameSiteOnly(c) && !desktop) return refuse(c, 'wrong_origin');
  if (!(await mayAsk(c))) return refuse(c, 'too_many');
  await next();
});

/** Keeps a copy, and gives back the code that opens it and the key that ends it. */
share.post('/create', async (c) => {
  if (!sameSiteOnly(c) && !fromDesktop(c)) return refuse(c, 'wrong_origin');
  const { SHARES, AI_ALLOWANCE, AUTH_KEYS, SHARE_OFF } = c.env;
  if (!SHARES || !AI_ALLOWANCE || !AUTH_KEYS || SHARE_OFF === '1') return refuse(c, 'not_set_up');
  const who = await whoIsAsking(c);
  if (!who) return refuse(c, 'signed_out');
  const body = await readBody(c, MAX_SHARE_BYTES + 1000);
  if (body === 'too-long') return refuse(c, 'too_large');
  const copy = readShared((body as { copy?: unknown } | undefined)?.copy);
  if (!copy) return refuse(c, 'not_valid');
  const bytes = sharedBytes(copy);
  if (bytes > MAX_SHARE_BYTES) return refuse(c, 'too_large');

  const person = await dailyName(who.id, AUTH_KEYS, 'sharing');
  const id = crypto.randomUUID();
  const held = await countIn<Held>(AI_ALLOWANCE, 'sharing', { do: 'hold', hold: { id, person, likely: shareOfPerson(bytes), most: shareOfAll(bytes) }, limits: LIMITS });
  if (!held.ok) {
    if (held.reason === 'running') return refuse(c, 'too_many');
    return refuse(c, held.reason === 'person' ? 'person_limit' : 'everyone_limit', { resetsAt: held.resetsAt });
  }
  const settle = (cost: 0 | null) => countIn(AI_ALLOWANCE, 'sharing', { do: 'settle', id, person, cost, limits: LIMITS }).catch(() => undefined);
  const key = randomText(32);
  const code = await codeFor(key);
  const expiresAt = Date.now() + SHARE_DAYS * 86_400_000;
  try {
    await SHARES.put(await nameOf(code), JSON.stringify(copy), { expiration: Math.floor(expiresAt / 1000), metadata: { expiresAt } });
  } catch (error) {
    await settle(0);
    // Cloudflare's own daily limit, which other things in the account may have used up. The message is not passed on.
    if (/limit exceeded/i.test(String(error))) return refuse(c, 'everyone_limit', { resetsAt: held.resetsAt });
    return refuse(c, 'failed');
  }
  await settle(null);
  return c.json({ code, key, expiresAt });
});

share.post('/open', async (c) => {
  if (!c.env.SHARES) return refuse(c, 'not_set_up');
  const code = ((await readBody(c, 1000)) as { code?: unknown } | undefined)?.code;
  if (!isShareCode(code)) return refuse(c, 'not_found');
  const { value, metadata } = await c.env.SHARES.getWithMetadata<{ expiresAt: number }>(await nameOf(code), 'text');
  if (value === null || !metadata || metadata.expiresAt <= Date.now()) return refuse(c, 'not_found');
  // It was checked when it was kept, and the app checks it again. Reading it here too would only cost time.
  return c.body(`{"expiresAt":${Number(metadata.expiresAt)},"copy":${value}}`, 200, { 'Content-Type': 'application/json; charset=utf-8' });
});

/** Ends a link. It can take a minute until every part of the world has heard. */
share.post('/end', async (c) => {
  if (!c.env.SHARES) return refuse(c, 'not_set_up');
  const key = ((await readBody(c, 1000)) as { key?: unknown } | undefined)?.key;
  if (!isShareKey(key)) return refuse(c, 'not_valid');
  const name = await nameOf(await codeFor(key));
  // Looking first keeps made-up keys from using the day's deletes.
  const { value } = await c.env.SHARES.getWithMetadata(name, 'stream');
  if (value === null) return c.json({ ended: true });
  await value.cancel();
  try {
    await c.env.SHARES.delete(name);
  } catch {
    return refuse(c, 'failed');
  }
  return c.json({ ended: true });
});
