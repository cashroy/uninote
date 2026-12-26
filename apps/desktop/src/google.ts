import type { DesktopSignInResult, DesktopTokenResult, GoogleAccount } from '@uninote/core';
import { app, shell } from 'electron';
import { createHash, randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { answer, type Page } from './ipc';
import { Secret } from './secrets';

/**
 * Google sign-in for the desktop app: the student's own browser, PKCE, and an address on this computer
 * that only listens while a sign-in is under way. The refresh token is kept encrypted by the operating
 * system and never reaches the page, which only gets access tokens that last an hour.
 * Nothing here may log a token, a code or an email address.
 */

const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.file', 'https://www.googleapis.com/auth/drive.appdata'];
const SCOPES = ['openid', 'email', 'profile', ...DRIVE_SCOPES];
const WAIT = 5 * 60_000;

// Filled in by build.mjs from apps/desktop/.env. Google does not treat a desktop app's secret as secret.
const CLIENT_ID = process.env.GOOGLE_DESKTOP_CLIENT_ID ?? '';
const CLIENT_SECRET = process.env.GOOGLE_DESKTOP_CLIENT_SECRET ?? '';

interface Saved {
  refreshToken: string;
  account: GoogleAccount;
}

const random = (bytes = 32) => randomBytes(bytes).toString('base64url');
const PAGE = (title: string, text: string) =>
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>UniNote</title><style>body{font:17px/1.5 system-ui,sans-serif;max-width:420px;margin:18vh auto;padding:0 24px;color-scheme:light dark}h1{font-size:28px}</style><h1>${title}</h1><p>${text}</p></html>`;

/** Proof of who is signed in, for UniNote's own server. It says nothing about their Drive and opens nothing at Google. */
export type IdToken = { ok: true; token: string } | { ok: false; reason: 'signed-out' | 'offline' | 'failed' };

export function registerGoogle(page: Page, focus: () => void) {
  // Only unpackaged builds can be pointed at a pretend Google.
  const fake = app.isPackaged ? undefined : process.env.UNINOTE_FAKE_GOOGLE_URL;
  const pages = fake
    ? { auth: `${fake}/o/oauth2/v2/auth`, token: `${fake}/token`, revoke: `${fake}/revoke` }
    : { auth: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', revoke: 'https://oauth2.googleapis.com/revoke' };
  const clientId = fake ? 'fake-desktop-client' : CLIENT_ID;
  const secret = new Secret('google-sign-in');

  let saved: Saved | null | undefined;
  const load = async (): Promise<Saved | null> => {
    if (saved !== undefined) return saved;
    const text = await secret.read();
    // Something may have been stored while this was reading.
    if (saved !== undefined) return saved;
    try {
      return (saved = text ? (JSON.parse(text) as Saved) : null);
    } catch {
      return (saved = null);
    }
  };
  const store = async (next: Saved | null) => {
    saved = next;
    proof = null;
    await secret.save(next && JSON.stringify(next));
  };
  let proof: { token: string; expiresAt: number } | null = null;
  const keepProof = (body: Record<string, unknown>) => {
    if (typeof body.id_token !== 'string') return;
    proof = { token: body.id_token, expiresAt: Date.now() + (Number(body.expires_in) || 3600) * 1000 };
  };

  const post = async (address: string, form: Record<string, string>) => {
    const response = await fetch(address, { method: 'POST', body: new URLSearchParams(form), signal: AbortSignal.timeout(15_000) });
    return { status: response.status, body: (await response.json().catch(() => ({}))) as Record<string, unknown> };
  };
  const askToken = (form: Record<string, string>) =>
    post(pages.token, { client_id: clientId, ...(CLIENT_SECRET && !fake ? { client_secret: CLIENT_SECRET } : {}), ...form });

  let stopWaiting: (() => void) | null = null;

  /** Opens the browser and waits for Google to send it back here with a code. */
  async function askInBrowser(): Promise<{ code: string; verifier: string; nonce: string; redirect: string } | 'cancelled' | 'timeout' | 'failed'> {
    const state = random();
    const verifier = random(48);
    const nonce = random();
    let server: Server | undefined;
    let timer: NodeJS.Timeout | undefined;
    try {
      return await new Promise((resolve) => {
        let redirect = '';
        server = createServer((request, response) => {
          const url = new URL(request.url ?? '/', 'http://127.0.0.1');
          const say = (status: number, title: string, text: string) =>
            response.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', Connection: 'close' }).end(PAGE(title, text));
          // Anything on this computer can call this address, so without our own `state` nothing happens.
          if (request.method !== 'GET' || url.pathname !== '/' || url.searchParams.get('state') !== state) return void say(404, 'Nothing here', 'You can close this page.');
          const code = url.searchParams.get('code');
          if (code) say(200, 'Back to UniNote', 'You can close this page and carry on in the app.');
          else say(200, 'Not signed in', 'Nothing was changed. You can close this page.');
          resolve(code ? { code, verifier, nonce, redirect } : url.searchParams.get('error') === 'access_denied' ? 'cancelled' : 'failed');
        });
        server.on('error', () => resolve('failed'));
        stopWaiting = () => resolve('cancelled');
        timer = setTimeout(() => resolve('timeout'), WAIT);
        server.listen(0, '127.0.0.1', () => {
          redirect = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
          const query = new URLSearchParams({
            client_id: clientId, redirect_uri: redirect, response_type: 'code', scope: SCOPES.join(' '), state, nonce,
            code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
            access_type: 'offline', prompt: 'select_account consent',
          });
          shell.openExternal(`${pages.auth}?${query}`).catch(() => resolve('failed'));
        });
      });
    } finally {
      clearTimeout(timer);
      stopWaiting = null;
      server?.close();
    }
  }

  function readAccount(idToken: unknown, nonce: string): GoogleAccount | null {
    try {
      const claims = JSON.parse(Buffer.from(String(idToken).split('.')[1]!, 'base64url').toString()) as Record<string, unknown>;
      const issuer = claims.iss === 'https://accounts.google.com' || claims.iss === 'accounts.google.com';
      if (!issuer || claims.aud !== clientId || claims.nonce !== nonce || !(Number(claims.exp) * 1000 > Date.now()) || typeof claims.sub !== 'string') return null;
      return { id: claims.sub, email: String(claims.email ?? ''), name: String(claims.name ?? '') };
    } catch {
      return null;
    }
  }

  async function signIn(): Promise<DesktopSignInResult> {
    if (!clientId) return { ok: false, reason: 'not-configured' };
    // A second press replaces the first: its browser tab may be long gone.
    stopWaiting?.();
    const answer = await askInBrowser();
    if (typeof answer === 'string') return { ok: false, reason: answer };
    focus();
    let result;
    try {
      result = await askToken({ grant_type: 'authorization_code', code: answer.code, code_verifier: answer.verifier, redirect_uri: answer.redirect });
    } catch {
      return { ok: false, reason: 'offline' };
    }
    const { status, body } = result;
    const account = readAccount(body.id_token, answer.nonce);
    if (status !== 200 || typeof body.refresh_token !== 'string' || !account) return { ok: false, reason: 'failed' };
    const granted = String(body.scope ?? '').split(' ');
    if (!DRIVE_SCOPES.every((s) => granted.includes(s))) {
      await post(pages.revoke, { token: body.refresh_token }).catch(() => undefined);
      return { ok: false, reason: 'drive' };
    }
    await store({ refreshToken: body.refresh_token, account });
    return { ok: true, account };
  }

  async function token(): Promise<DesktopTokenResult> {
    const current = await load();
    if (!current) return { ok: false, reason: 'signed-out' };
    let result;
    try {
      result = await askToken({ grant_type: 'refresh_token', refresh_token: current.refreshToken });
    } catch {
      return { ok: false, reason: 'offline' };
    }
    const { status, body } = result;
    if (body.error === 'invalid_grant') {
      // Someone may have signed in again while this was waiting. Only forget the one that was refused.
      if (saved === current) await store(null);
      return { ok: false, reason: 'signed-out' };
    }
    if (status !== 200 || typeof body.access_token !== 'string') return { ok: false, reason: status >= 500 || status === 429 ? 'offline' : 'failed' };
    if (typeof body.refresh_token === 'string' && saved === current) await store({ ...current, refreshToken: body.refresh_token });
    if (saved && saved.account.id === current.account.id) keepProof(body);
    return { ok: true, token: body.access_token, expiresAt: Date.now() + (Number(body.expires_in) || 3600) * 1000, account: current.account };
  }

  async function idToken(fresh = false): Promise<IdToken> {
    if (!(await load())) return { ok: false, reason: 'signed-out' };
    if (fresh || !proof || proof.expiresAt < Date.now() + 60_000) {
      proof = null;
      const result = await token();
      if (!result.ok) return result;
    }
    // Set again by `token`, which TypeScript cannot see.
    const now = proof as { token: string } | null;
    return now ? { ok: true, token: now.token } : { ok: false, reason: 'failed' };
  }

  async function signOut(revoke: boolean): Promise<{ revoked: boolean }> {
    const current = await load();
    await store(null);
    if (!current || !revoke) return { revoked: true };
    const answer = await post(pages.revoke, { token: current.refreshToken }).catch(() => null);
    return { revoked: answer?.status === 200 || answer?.status === 400 };
  }

  const actions = { 'sign-in': signIn, cancel: async () => stopWaiting?.(), token, 'sign-out': () => signOut(true), 'forget': () => signOut(false) };
  for (const [name, run] of Object.entries(actions)) answer(page, `google:${name}`, () => run());
  return { idToken };
}
