/** Bindings and secrets. Each milestone adds its own, all optional until launch sets them. */
export interface Env {
  ASSETS: Fetcher;

  // Google sign-in (milestone 2). Without the first three, the app works but says sign-in is not set up.
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** Keys for the sign-in cookie, newest first: `name:base64,name:base64`. See plan/SETUP.md. */
  AUTH_KEYS?: string;
  /** The desktop app's own Google client, so that it can use the built-in AI too. The same one that is built into it. */
  GOOGLE_DESKTOP_CLIENT_ID?: string;
  /** Where the site is reached, e.g. `https://uninote.cashroy.uk`. Defaults to the address of the request. */
  PUBLIC_ORIGIN?: string;
  /** Local development only: a pretend Google. Ignored unless the site itself is on localhost. */
  FAKE_GOOGLE_URL?: string;

  /** Moodle calendar (milestone 6): how often one address may ask. Without it, a simpler count in memory is used. */
  ICS_LIMIT?: RateLimit;
  // The built-in AI allowance (milestone 5). Without the first two, the app says it is not set up.
  AI?: { run(model: string, input: Record<string, unknown>): Promise<unknown> };
  /** Counts what is used. See ai/ledger.ts. */
  AI_ALLOWANCE?: DurableObjectNamespace;
  /** Neurons a day for one person and for everyone. Never more than what is free. Defaults: 400 and 9000. */
  AI_PERSON_DAILY?: string;
  AI_TOTAL_DAILY?: string;
  /** `1` turns the built-in AI off for everyone. */
  AI_OFF?: string;

  /** Sharing by link (milestone 10): the copies. Without it, or `AI_ALLOWANCE` or `AUTH_KEYS`, no links can be made. */
  SHARES?: KVNamespace;
  /** How often one address may open or end links. Without it, a simpler count in memory is used. */
  SHARE_LIMIT?: RateLimit;
  /** `1` stops new links. Ones that exist still open. */
  SHARE_OFF?: string;
  /** Local development only: `1` for pretend answers. Ignored unless the site itself is on localhost. */
  FAKE_AI?: string;
}

export type App = { Bindings: Env };
