import type { Database } from '@uninote/core';
import type { Written } from './format';

/** One file of this device's in Drive. */
export interface OwnFile {
  id: string;
  kind: 'log' | 'snapshot';
  to: number;
  bytes: number;
}

/** Everything sync remembers, kept as one entry so that it can never be half saved. */
export interface State {
  /** The Google account this library belongs to. Null until it is linked. */
  account: string | null;
  /** This device's files in Drive. */
  own: OwnFile[];
  history: Written[];
  /** Changes up to here in the local log are in Drive. */
  pushed: number;
  /** Send everything next time, rather than only what changed. */
  snapshotDue: boolean;
  /** An upload that was started. Its answer may have been lost. */
  outbox: { id: string; nonce: string; kind: 'log' | 'snapshot'; from: number; to: number } | null;
  /** Files of this device's that a newer snapshot replaces. */
  discard: string[];
  /** Other devices' files that have been merged, and when each was last listed. */
  seen: Record<string, number>;
  /** Files to read again once this device's next snapshot is in Drive. See `partFromCopy`. */
  reread: string[];
  /** Database version they were merged with. */
  schema: number;
  /** The latest "delete everything" this device knows about and has accepted. */
  erased: string | null;
  /** An erase that happened elsewhere, waiting for the student to choose. */
  blockedBy: string | null;
  /** Since when this device's files have been missing from Drive. */
  missingSince: number | null;
  lastSyncedAt: number | null;
  /** What the visible files should look like, as of the last time that was done. */
  filesDone: string | null;
  filesAt: number;
}

export const freshState = (account: string | null): State => ({
  account, own: [], history: [], pushed: 0, snapshotDue: true, outbox: null, discard: [], seen: {}, reread: [], schema: 0, erased: null, blockedBy: null,
  missingSince: null, lastSyncedAt: null, filesDone: null, filesAt: 0,
});

const AREA = 'sync';

export async function readState(db: Database): Promise<State> {
  return { ...freshState(null), ...(await db.local.get<Partial<State>>(AREA, 'state')) };
}
export const writeState = (db: Database, state: State): Promise<void> => db.local.set(AREA, 'state', state);

/** The account this library syncs with, or null. */
export const linkedAccount = async (db: Database): Promise<string | null> => (await readState(db)).account;

/** Keep every file on this device, instead of downloading each one when it is opened. */
export const keepsOffline = async (db: Database): Promise<boolean> => (await db.local.get<boolean>(AREA, 'keepOffline')) ?? false;
export const setKeepOffline = (db: Database, on: boolean): Promise<void> => db.local.set(AREA, 'keepOffline', on);
