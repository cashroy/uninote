import type { GoogleAccount } from '@uninote/core';
import { type AccessToken, SyncError, type TokenSource } from '@uninote/sync';

/** How a sign-in ended. `ok` on the web only shows after Google has sent the student back here. */
export type SignInResult = 'ok' | 'cancelled' | 'drive' | 'failed' | 'expired' | 'offline' | 'not-configured' | 'timeout' | 'leaving';

/** What differs between the web, where our Worker does the talking, and the desktop app. */
export interface GoogleSignIn extends TokenSource {
  signIn(hint?: string): Promise<SignInResult>;
  cancel(): void;
  /** Who is signed in now. Throws a `SyncError`. */
  whoami(): Promise<GoogleAccount>;
  /** Google ends access on all of the person's devices. Throws when this device could not be signed out. */
  signOut(): Promise<{ revoked: boolean }>;
  /** Back out of a sign-in on this device only. */
  forget(): Promise<void>;
  /** Tests and local development on the web only: where the pretend Google is. */
  readonly driveUrl: string | undefined;
}

interface Granted {
  token: string;
  expiresAt: number;
  account: GoogleAccount;
  driveUrl?: string | undefined;
}

abstract class Base implements GoogleSignIn {
  // Access tokens stay in memory: never in storage, where anything on the page could find them later.
  protected granted: Granted | null = null;
  private asking: Promise<Granted> | null = null;

  protected abstract ask(): Promise<Granted>;
  abstract signIn(hint?: string): Promise<SignInResult>;
  abstract signOut(): Promise<{ revoked: boolean }>;
  abstract forget(): Promise<void>;
  cancel() {}

  get driveUrl() {
    return this.granted?.driveUrl;
  }

  private async current(fresh = false): Promise<Granted> {
    if (!fresh && this.granted && this.granted.expiresAt > Date.now() + 60_000) return this.granted;
    this.asking ??= this.ask().finally(() => (this.asking = null));
    return (this.granted = await this.asking);
  }

  async getAccessToken({ fresh }: { fresh?: boolean } = {}): Promise<AccessToken> {
    const { token, account } = await this.current(fresh);
    return { token, accountId: account.id };
  }

  async whoami() {
    this.granted = null;
    return (await this.current()).account;
  }
}

class WebSignIn extends Base {
  private async post(path: string, body: object = {}): Promise<{ status: number; body: Record<string, unknown> }> {
    let response: Response;
    try {
      response = await fetch(`/api/auth/${path}`, {
        method: 'POST', headers: { 'X-UniNote': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin', cache: 'no-store',
      });
    } catch {
      throw new SyncError('offline', 'Could not reach UniNote');
    }
    return { status: response.status, body: (await response.json().catch(() => ({}))) as Record<string, unknown> };
  }

  protected async ask(): Promise<Granted> {
    const { status, body } = await this.post('token');
    if (status === 200) return body as unknown as Granted;
    if (status === 401) throw new SyncError('sign-in', 'Signed out');
    if (status === 403 && body.error === 'no_drive') throw new SyncError('permission', 'No Drive permission');
    throw new SyncError(status >= 500 ? 'busy' : 'other', `Sign-in answered ${status}`);
  }

  async signIn(hint?: string): Promise<SignInResult> {
    try {
      const { status, body } = await this.post('start', { hint });
      if (status !== 200 || typeof body.address !== 'string') return body.error === 'not_configured' || status === 404 ? 'not-configured' : 'failed';
      location.assign(body.address);
      return 'leaving';
    } catch {
      return 'offline';
    }
  }

  async signOut() {
    const { status, body } = await this.post('sign-out');
    if (status !== 200) throw new SyncError('other', 'Could not sign out');
    this.granted = null;
    return { revoked: body.revoked === true };
  }

  async forget() {
    this.granted = null;
    await this.post('sign-out', { revoke: false });
  }
}

class DesktopSignIn extends Base {
  private readonly bridge = window.uninote!.google;

  protected async ask(): Promise<Granted> {
    const result = await this.bridge.token();
    if (result.ok) return result;
    throw new SyncError(result.reason === 'signed-out' ? 'sign-in' : result.reason === 'offline' ? 'offline' : 'other', 'No access token');
  }

  async signIn(): Promise<SignInResult> {
    const result = await this.bridge.signIn();
    return result.ok ? 'ok' : result.reason;
  }

  override cancel() {
    void this.bridge.cancel();
  }

  async signOut() {
    this.granted = null;
    return this.bridge.signOut();
  }

  async forget() {
    this.granted = null;
    await this.bridge.forget();
  }
}

export const googleSignIn = (): GoogleSignIn => (window.uninote?.google ? new DesktopSignIn() : new WebSignIn());
