import { type Context, Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { App, Env } from '../env';
import { readDesktopToken } from './desktop';
import { type Account, Google, GoogleError, hasDrive } from './google';
import { type Keys, open, randomText, readKeys, seal } from './seal';

/**
 * Google sign-in for the web app. Served under /api/auth.
 *
 * UniNote keeps no list of users. The refresh token lives only in an encrypted cookie that scripts
 * cannot read; the page gets access tokens that last an hour and keeps them in memory.
 * Nothing here may log a token, a code, an email address or a request address.
 */
export const auth = new Hono<App>();

interface Session {
  refreshToken: string;
  account: Account;
}
interface Started {
  state: string;
  verifier: string;
  nonce: string;
  at: number;
}

const TEN_MINUTES = 600;
/** Google drops a refresh token that has not been used for six months. */
const SIX_MONTHS = 180 * 24 * 3600;

type C = Context<App>;
const originOf = (c: C) => c.env.PUBLIC_ORIGIN ?? new URL(c.req.url).origin;
const secure = (c: C) => originOf(c).startsWith('https:');
// Safari refuses Secure cookies on http://localhost, so only local development goes without.
const cookieName = (c: C, name: 'session' | 'start') => `${secure(c) ? '__Secure-' : ''}uninote-${name}`;
const cookieRules = { session: { path: '/api', sameSite: 'Strict' }, start: { path: '/api/auth', sameSite: 'Lax' } } as const;

const keep = (c: C, name: 'session' | 'start', value: string, maxAge: number) =>
  setCookie(c, cookieName(c, name), value, { httpOnly: true, secure: secure(c), maxAge, ...cookieRules[name] });
const forget = (c: C, name: 'session' | 'start') => deleteCookie(c, cookieName(c, name), { secure: secure(c), path: cookieRules[name].path });

interface Setup {
  google: Google;
  keys: Keys;
}
async function setup(c: C): Promise<Setup | undefined> {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, AUTH_KEYS } = c.env as Partial<Env>;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !AUTH_KEYS) return undefined;
  return { google: new Google({ ...c.env, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET }, originOf(c)), keys: await readKeys(AUTH_KEYS) };
}

const readSession = (c: C, keys: Keys) => open<Session>(getCookie(c, cookieName(c, 'session')), 'session', keys);

const bearer = (c: C) => /^Bearer ([\w.-]+)$/.exec(c.req.header('Authorization') ?? '')?.[1];

/**
 * Whether this comes from the desktop app, by how it asks. It proves nothing yet: `whoIsAsking` checks the token.
 * It is safe next to `sameSiteOnly` because a page on another site cannot add this header: its browser asks us
 * first, and we never say yes. Such a request is never let in by the cookie instead.
 */
export const fromDesktop = (c: C): boolean => c.req.header('Authorization') !== undefined && c.req.header('Origin') === undefined;

/**
 * For other parts of the Worker: who is asking, or null when nobody is signed in. It only reads the
 * cookie or the desktop app's token, so it is quick, but it does not notice when access was removed at Google.
 * Pair it with `sameSiteOnly`, or `fromDesktop`, on anything that changes something or costs something.
 */
export async function whoIsAsking(c: C): Promise<{ id: string } | null> {
  if (c.req.header('Authorization') !== undefined) {
    const token = bearer(c);
    return token ? readDesktopToken(token, c.env, originOf(c)) : null;
  }
  if (!c.env.AUTH_KEYS) return null;
  const session = await readSession(c, await readKeys(c.env.AUTH_KEYS));
  return session ? { id: session.value.account.id } : null;
}

/** True only for requests made by our own pages. Another site cannot fake `Origin` or add the header. */
export function sameSiteOnly(c: C): boolean {
  const site = c.req.header('Sec-Fetch-Site');
  return c.req.header('Origin') === originOf(c) && c.req.header('X-UniNote') === '1' && (site === undefined || site === 'same-origin');
}

auth.use('*', async (c, next) => {
  if (c.req.method === 'POST' && !sameSiteOnly(c)) return c.json({ error: 'wrong_origin' }, 403);
  await next();
  c.header('Referrer-Policy', 'no-referrer');
});

const redirectAddress = (c: C) => `${originOf(c)}/api/auth/callback`;

/** Starts a sign-in. The page then goes to the address it gets back. */
auth.post('/start', async (c) => {
  const s = await setup(c);
  if (!s) return c.json({ error: 'not_configured' }, 503);
  const body: { hint?: unknown } = await c.req.json<{ hint?: unknown }>().catch(() => ({}));
  const hint = typeof body.hint === 'string' && body.hint.length < 200 ? body.hint : undefined;
  const started: Started = { state: randomText(), verifier: randomText(48), nonce: randomText(), at: Date.now() };
  keep(c, 'start', await seal(started, 'start', s.keys), TEN_MINUTES);
  return c.json({ address: await s.google.signInAddress({ ...started, redirect: redirectAddress(c), hint }) });
});

/** Google sends the student back here. */
auth.get('/callback', async (c) => {
  const back = (result: 'ok' | 'cancelled' | 'drive' | 'failed' | 'expired') => c.redirect(`${originOf(c)}/app/settings?signin=${result}#account`, 303);
  const s = await setup(c);
  if (!s) return back('failed');
  const started = (await open<Started>(getCookie(c, cookieName(c, 'start')), 'start', s.keys))?.value;
  forget(c, 'start');
  // No matching start means the link did not come from this browser, or it took too long.
  if (!started || Date.now() - started.at > TEN_MINUTES * 1000 || c.req.query('state') !== started.state) return back('expired');
  if (c.req.query('error')) return back(c.req.query('error') === 'access_denied' ? 'cancelled' : 'failed');
  try {
    const tokens = await s.google.exchange(c.req.query('code') ?? '', started.verifier, redirectAddress(c));
    const account = s.google.readAccount(tokens.idToken, started.nonce);
    if (!hasDrive(tokens.scopes)) {
      // Without Drive there is nothing to sign in for. Hand back what was given, so trying again starts clean.
      await s.google.revoke(tokens.refreshToken ?? tokens.accessToken);
      return back('drive');
    }
    if (!tokens.refreshToken) return back('failed');
    keep(c, 'session', await seal({ refreshToken: tokens.refreshToken, account } satisfies Session, 'session', s.keys), SIX_MONTHS);
    return back('ok');
  } catch (error) {
    console.error(error instanceof GoogleError ? error.message : 'Sign-in failed');
    return back('failed');
  }
});

/** A fresh access token, for the page to keep in memory. */
auth.post('/token', async (c) => {
  const s = await setup(c);
  if (!s) return c.json({ error: 'not_configured' }, 503);
  const session = await readSession(c, s.keys);
  if (!session) {
    forget(c, 'session');
    return c.json({ error: 'signed_out' }, 401);
  }
  const { account, refreshToken } = session.value;
  try {
    const tokens = await s.google.refresh(refreshToken);
    if (!hasDrive(tokens.scopes)) return c.json({ error: 'no_drive' }, 403);
    // Written again each time, which moves it to the newest key and starts its six months over.
    keep(c, 'session', await seal({ refreshToken: tokens.refreshToken ?? refreshToken, account } satisfies Session, 'session', s.keys), SIX_MONTHS);
    return c.json({ token: tokens.accessToken, expiresAt: Date.now() + tokens.expiresIn * 1000, account, ...(s.google.driveUrl ? { driveUrl: s.google.driveUrl } : {}) });
  } catch (error) {
    if (!(error instanceof GoogleError)) throw error;
    if (error.kind === 'ended') {
      // Access was removed, or it ran out. In testing mode Google does this after 7 days.
      forget(c, 'session');
      return c.json({ error: 'signed_out' }, 401);
    }
    console.error(error.message);
    return c.json({ error: error.kind === 'unreachable' ? 'google_unreachable' : 'google_refused' }, 502);
  }
});

/**
 * Forgets the cookie and ends access at Google, even when Google cannot be reached. Google ends it on all
 * of the person's devices. With `{ "revoke": false }` only this browser is signed out, for backing out
 * of a sign-in that was never finished.
 */
auth.post('/sign-out', async (c) => {
  const s = await setup(c);
  const session = s && (await readSession(c, s.keys));
  const body: { revoke?: unknown } = await c.req.json<{ revoke?: unknown }>().catch(() => ({}));
  const revoked = body.revoke !== false && (!s || !session || (await s.google.revoke(session.value.refreshToken)));
  forget(c, 'session');
  return c.json({ revoked });
});
