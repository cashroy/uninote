import type { Env } from '../env';
import { fromBase64Url, toBase64Url } from './seal';

const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.file', 'https://www.googleapis.com/auth/drive.appdata'];
/** Exactly these. Anything broader needs a security review by Google, and UniNote has no use for it. */
export const SCOPES = ['openid', 'email', 'profile', ...DRIVE_SCOPES];

export interface Account {
  /** Google's fixed id for the person. */
  id: string;
  email: string;
  name: string;
}

export interface Tokens {
  accessToken: string;
  expiresIn: number;
  refreshToken: string | undefined;
  scopes: string[];
  idToken: string | undefined;
}

/** `ended`: Google no longer accepts this sign-in. `unreachable`: try again later. */
export class GoogleError extends Error {
  readonly kind: 'ended' | 'unreachable' | 'refused';
  constructor(kind: 'ended' | 'unreachable' | 'refused', code: string) {
    // `code` is one of Google's fixed words, never anything about the person.
    super(`Google sign-in: ${kind} ${code}`);
    this.name = 'GoogleError';
    this.kind = kind;
  }
}

const isLocal = (origin: string) => ['localhost', '127.0.0.1'].includes(new URL(origin).hostname);

export class Google {
  readonly driveUrl: string | undefined;
  private readonly id: string;
  private readonly secret: string;
  private readonly fetch: typeof fetch;
  private readonly pages: { auth: string; token: string; revoke: string };

  constructor(env: Env & { GOOGLE_CLIENT_ID: string; GOOGLE_CLIENT_SECRET: string }, origin: string, fetcher: typeof fetch = (...a) => fetch(...a)) {
    this.id = env.GOOGLE_CLIENT_ID;
    this.secret = env.GOOGLE_CLIENT_SECRET;
    this.fetch = fetcher;
    const fake = isLocal(origin) ? env.FAKE_GOOGLE_URL : undefined;
    this.driveUrl = fake;
    this.pages = fake
      ? { auth: `${fake}/o/oauth2/v2/auth`, token: `${fake}/token`, revoke: `${fake}/revoke` }
      : { auth: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', revoke: 'https://oauth2.googleapis.com/revoke' };
  }

  async signInAddress(o: { redirect: string; state: string; nonce: string; verifier: string; hint?: string | undefined }): Promise<string> {
    const challenge = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(o.verifier));
    const query = new URLSearchParams({
      client_id: this.id, redirect_uri: o.redirect, response_type: 'code', scope: SCOPES.join(' '), state: o.state, nonce: o.nonce,
      code_challenge: toBase64Url(new Uint8Array(challenge)), code_challenge_method: 'S256', access_type: 'offline',
      // Asking for consent each time is the only way to be sure of a refresh token.
      prompt: o.hint ? 'consent' : 'select_account consent',
    });
    if (o.hint) query.set('login_hint', o.hint);
    return `${this.pages.auth}?${query}`;
  }

  exchange(code: string, verifier: string, redirect: string): Promise<Tokens> {
    return this.token({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirect });
  }

  refresh(refreshToken: string): Promise<Tokens> {
    return this.token({ grant_type: 'refresh_token', refresh_token: refreshToken });
  }

  /** True when Google confirms that access has ended. */
  async revoke(token: string): Promise<boolean> {
    try {
      const response = await this.post(this.pages.revoke, { token });
      // 400 means the token had already stopped working, which is just as good.
      return response.ok || response.status === 400;
    } catch {
      return false;
    }
  }

  private post(address: string, form: Record<string, string>): Promise<Response> {
    return this.fetch(address, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form).toString(),
      signal: AbortSignal.timeout(10_000),
    });
  }

  private async token(form: Record<string, string>): Promise<Tokens> {
    let response: Response;
    let body: Record<string, unknown>;
    try {
      response = await this.post(this.pages.token, { client_id: this.id, client_secret: this.secret, ...form });
      body = (await response.json()) as Record<string, unknown>;
    } catch {
      throw new GoogleError('unreachable', 'network');
    }
    if (!response.ok) {
      const code = typeof body.error === 'string' && /^\w{1,40}$/.test(body.error) ? body.error : String(response.status);
      throw new GoogleError(code === 'invalid_grant' ? 'ended' : response.status >= 500 || response.status === 429 ? 'unreachable' : 'refused', code);
    }
    if (typeof body.access_token !== 'string') throw new GoogleError('refused', 'no_token');
    return {
      accessToken: body.access_token,
      expiresIn: Number(body.expires_in) || 3600,
      refreshToken: typeof body.refresh_token === 'string' ? body.refresh_token : undefined,
      scopes: String(body.scope ?? '').split(' '),
      idToken: typeof body.id_token === 'string' ? body.id_token : undefined,
    };
  }

  /**
   * Who signed in. The token came straight from Google over HTTPS in answer to our own request, so its
   * signature does not need checking, but who it is for and which sign-in it belongs to do.
   */
  readAccount(idToken: string | undefined, nonce: string): Account {
    let claims: Record<string, unknown>;
    try {
      claims = JSON.parse(new TextDecoder().decode(fromBase64Url(idToken!.split('.')[1]!))) as Record<string, unknown>;
    } catch {
      throw new GoogleError('refused', 'bad_id_token');
    }
    const issuer = claims.iss === 'https://accounts.google.com' || claims.iss === 'accounts.google.com';
    if (!issuer || claims.aud !== this.id || claims.nonce !== nonce || !(Number(claims.exp) * 1000 > Date.now()) || typeof claims.sub !== 'string' || !claims.sub) {
      throw new GoogleError('refused', 'wrong_id_token');
    }
    const text = (v: unknown) => (typeof v === 'string' ? v.slice(0, 200) : '');
    return { id: claims.sub, email: text(claims.email), name: text(claims.name) };
  }
}

/** People can untick Drive on Google's page and still sign in. */
export const hasDrive = (scopes: readonly string[]) => DRIVE_SCOPES.every((s) => scopes.includes(s));
