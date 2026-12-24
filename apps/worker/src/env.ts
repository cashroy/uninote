/** Bindings and secrets. Each milestone adds its own, all optional until launch sets them. */
export interface Env {
  ASSETS: Fetcher;

  // Google sign-in (milestone 2). Without the first three, the app works but says sign-in is not set up.
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** Keys for the sign-in cookie, newest first: `name:base64,name:base64`. See plan/SETUP.md. */
  AUTH_KEYS?: string;
  /** Where the site is reached, e.g. `https://uninote.cashroy.uk`. Defaults to the address of the request. */
  PUBLIC_ORIGIN?: string;
  /** Local development only: a pretend Google. Ignored unless the site itself is on localhost. */
  FAKE_GOOGLE_URL?: string;

  /** Moodle calendar (milestone 6): how often one address may ask. Without it, a simpler count in memory is used. */
  ICS_LIMIT?: RateLimit;
}

export type App = { Bindings: Env };
