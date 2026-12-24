export interface GoogleAccount {
  /** Google's fixed id for the person. An email address can change; this does not. */
  id: string;
  email: string;
  name: string;
}

export type DesktopSignInResult =
  | { ok: true; account: GoogleAccount }
  /** `drive`: they left the Drive boxes unticked. `not-configured`: this build has no Google client. */
  | { ok: false; reason: 'cancelled' | 'timeout' | 'drive' | 'offline' | 'not-configured' | 'failed' };

export type DesktopTokenResult =
  | { ok: true; token: string; expiresAt: number; account: GoogleAccount; /** Tests only. */ driveUrl?: string }
  | { ok: false; reason: 'signed-out' | 'offline' | 'failed' };

export interface DesktopGoogle {
  signIn(): Promise<DesktopSignInResult>;
  /** Stop waiting for the browser. */
  cancel(): Promise<void>;
  token(): Promise<DesktopTokenResult>;
  /** Google then ends access on all of the person's devices. */
  signOut(): Promise<{ revoked: boolean }>;
  /** Sign out here only, for backing out of a sign-in that was never finished. */
  forget(): Promise<unknown>;
}

/** What the desktop app adds to the page, as `window.uninote`. Absent in a browser. */
export interface DesktopBridge {
  /** Google sign-in through the system browser. The refresh token never reaches the page. */
  readonly google: DesktopGoogle;
  readonly platform: 'win32' | 'darwin' | 'linux';
  readonly version: string;
  /** Colours the Windows window buttons to match the app. */
  setTitleBar(colours: { background: string; symbols: string }): void;
}

declare global {
  interface Window {
    readonly uninote?: DesktopBridge;
  }
}
