import 'fake-indexeddb/auto';
import { type Database, type FileStore, type Migration, newId, openDatabase, openFileStore, TABLE_NAMES } from '@uninote/core';
import { createSyncEngine, linkAccount, SyncError, type SyncEngine, type SyncOptions, type SyncState } from '../src/index';
import { FakeGoogle, type FakeOptions, seeded } from '../src/fake/google';

export const ME = 'alex@example.com';

export interface World {
  google: FakeGoogle;
  random: () => number;
  now: () => number;
  forward: (ms: number) => void;
}

/** A pretend Google and a clock that only moves when told to, or when something waits. */
export function world(options: FakeOptions & { seed?: number } = {}): World {
  let at = Date.UTC(2027, 2, 1);
  const random = seeded(options.seed ?? 1);
  const now = () => at;
  const forward = (ms: number) => void (at += Math.ceil(ms));
  const google = new FakeGoogle({ now, random, sleep: async (ms) => forward(ms), ...options });
  return { google, random, now, forward };
}

export interface Device {
  name: string;
  db: Database;
  files: FileStore;
  engine: SyncEngine;
  tokens: { email: string; refused: boolean };
  online: boolean;
  sync: (options?: { full?: boolean }) => Promise<SyncState>;
  /** Close the app and open it again with the same storage. */
  restart: () => Promise<void>;
}

export async function device(w: World, options: { name?: string; database?: string; email?: string; skew?: number; link?: boolean; migrations?: readonly Migration[]; engine?: Partial<SyncOptions> } = {}): Promise<Device> {
  const { name = 'device', database = `sync-${newId()}`, email = ME, skew = 0, link = true } = options;
  const tokens = { email, refused: false };
  let token: { token: string; accountId: string; email: string } | null = null;
  const d = { name, tokens, online: true } as Device;
  const open = async () => {
    const now = () => w.now() + skew;
    d.db = await openDatabase({ name: database, now, ...(options.migrations ? { migrations: options.migrations } : {}) });
    d.files = await openFileStore(d.db);
    if (link) await linkAccount(d.db, w.google.user(email).id);
    d.engine = createSyncEngine({
      db: d.db, files: d.files, accountId: w.google.user(email).id, now, isOnline: () => d.online,
      tokens: {
        async getAccessToken(o) {
          if (tokens.refused) throw new SyncError('sign-in', 'Signed out');
          if (o?.fresh || token?.email !== tokens.email) token = { ...w.google.tokenFor(tokens.email), email: tokens.email };
          return token;
        },
      },
      drive: { fetch: w.google.fetch, sleep: async (ms) => w.forward(ms), random: w.random, baseUrl: 'https://google.test' },
      ...options.engine,
    });
    d.sync = (o) => d.engine.syncNow(o);
  };
  d.restart = async () => {
    d.engine.stop();
    d.db.close();
    await open();
  };
  await open();
  return d;
}

/** Everything a device shows or keeps, ready to compare. */
export async function contents(db: Database) {
  const { tables } = await db.log.snapshot();
  return Object.fromEntries(TABLE_NAMES.map((t) => [t, [...(tables[t] ?? [])].sort((a, b) => (a.id < b.id ? -1 : 1))]));
}

/** Copy a whole library, as a cloned computer or a restored backup would. */
export async function clone(from: Database, name = `sync-${newId()}`): Promise<string> {
  const copy = await openDatabase({ name });
  const stores = [...from.idb.objectStoreNames];
  // Read in one go: a sync may be running, and a real backup is of one moment.
  const read = from.idb.transaction(stores);
  const all = await Promise.all(stores.map(async (name) => {
    const store = read.objectStore(name);
    const [keys, values] = await Promise.all([store.getAllKeys(), store.getAll()]);
    return { name, keys, values };
  }));
  for (const { name: store, keys, values } of all) {
    const write = copy.idb.transaction(store, 'readwrite');
    await write.store.clear();
    for (const [i, value] of values.entries()) await (write.store.keyPath ? write.store.put(value) : write.store.put(value, keys[i]));
    await write.done;
  }
  // A real copy carries on numbering where the original was, even when its log had been trimmed.
  const trimmed = (await copy.idb.get('_meta', 'trimmed')) as number | undefined;
  if (trimmed && !(await copy.idb.get('_changes', trimmed))) {
    await copy.idb.put('_changes', { seq: trimmed });
    await copy.idb.delete('_changes', trimmed);
  }
  copy.close();
  return name;
}

export const settle = async (w: World, devices: Device[], rounds = 6) => {
  for (let i = 0; i < rounds; i++) {
    w.forward(60_000);
    for (const d of devices) await d.sync({ full: i >= rounds - 2 });
  }
};
