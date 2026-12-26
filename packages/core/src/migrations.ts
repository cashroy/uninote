import type { IDBPDatabase, IDBPTransaction } from 'idb';
import { isListField, TABLE_NAMES, TABLES } from './schema';

export type UpgradeTransaction = IDBPTransaction<unknown, string[], 'versionchange'>;

export interface Migration {
  version: number;
  about: string;
  /** Only await calls on `db` and `tx` here. Awaiting anything else ends the transaction early. */
  up(db: IDBPDatabase, tx: UpgradeTransaction): Promise<void> | void;
}

/**
 * Every version of the local database, oldest first. Never edit one that has shipped: add another.
 *
 * Version 1 reads the table list as it was at launch from schema.ts. A later table or index needs its
 * own migration that creates it only if it is missing, because new installs run them all.
 */
export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    about: 'First version: every table, the change log, and device-only storage',
    up(db) {
      for (const name of TABLE_NAMES) {
        const store = db.createObjectStore(name, { keyPath: 'id' });
        for (const field of TABLES[name].indexes) store.createIndex(field, field, { multiEntry: isListField(name, field) });
      }
      db.createObjectStore('_changes', { keyPath: 'seq', autoIncrement: true });
      db.createObjectStore('_meta');
      db.createObjectStore('_local');
      db.createObjectStore('_blobs', { keyPath: 'hash' });
    },
  },
  {
    version: 2,
    about: 'Handwriting: notebooks, their pages, and the ink on them',
    up(db) {
      for (const name of ['notebooks', 'inkPages', 'inkChunks'] as const) {
        if (db.objectStoreNames.contains(name)) continue;
        const store = db.createObjectStore(name, { keyPath: 'id' });
        for (const field of TABLES[name].indexes) store.createIndex(field, field, { multiEntry: isListField(name, field) });
      }
    },
  },
  {
    version: 3,
    about: 'Links that were shared, and when each device last synced',
    up(db) {
      for (const name of ['shares', 'devices'] as const) if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
    },
  },
];

export const SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1]!.version;

export async function runMigrations(
  db: IDBPDatabase,
  tx: UpgradeTransaction,
  from: number,
  migrations: readonly Migration[],
): Promise<void> {
  for (const migration of migrations) {
    if (migration.version > from) await migration.up(db, tx);
  }
}
