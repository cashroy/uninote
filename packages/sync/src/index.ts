/**
 * Contract for the Drive sync engine. Types only: milestone 2 builds it.
 * It works through `db.log` (this device's changes), `db.applyChanges` and `db.applySnapshot`.
 */

export type SyncState =
  | { status: 'off' }
  | { status: 'idle'; lastSyncedAt: number | null }
  | { status: 'syncing'; done: number; total: number | null }
  | { status: 'offline'; lastSyncedAt: number | null }
  /** `message` says what went wrong and what to do next, in plain words. */
  | { status: 'error'; message: string; canRetry: boolean; lastSyncedAt: number | null };

export interface SyncEngine {
  readonly state: SyncState;
  onState(listener: (state: SyncState) => void): () => void;
  /** Push and pull now. Resolves when finished; failures show up in `state`, never as lost data. */
  syncNow(): Promise<void>;
  /** Download a file's contents if they are only in Drive. */
  fetchFile(hash: string): Promise<Blob>;
  stop(): void;
}

/** Gives a short-lived Google access token. The web and desktop apps each have their own. */
export interface TokenSource {
  getAccessToken(): Promise<string>;
}
