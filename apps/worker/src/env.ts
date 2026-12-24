/** Bindings and secrets. Each milestone adds its own, all optional until launch sets them. */
export interface Env {
  ASSETS: Fetcher;
}

export type App = { Bindings: Env };
