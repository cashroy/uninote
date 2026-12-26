import { type DBSchema, openDB } from 'idb';
import { newId } from './ids';

/**
 * Which libraries this device holds. Nearly everyone has one, called `uninote`. A second appears when
 * someone signs in with a different Google account: each account's notes stay in a library of their
 * own, so two people sharing a computer never have their notes mixed.
 */
export interface LibraryEntry {
  /** Name of its database. */
  name: string;
  /** The Google account it syncs with, or null when it has never been signed in. */
  account: { id: string; email: string } | null;
}

export const FIRST_LIBRARY = 'uninote';

/** Where a library keeps its files. The first one uses the original folder. */
export const libraryFolder = (name: string) => (name === FIRST_LIBRARY ? 'files' : `files-${name}`);

interface Schema extends DBSchema {
  libraries: { key: string; value: LibraryEntry };
  meta: { key: string; value: string };
  /** Waiting to be deleted at the next start, when nothing has them open. */
  removals: { key: string; value: string };
}

const open = () =>
  openDB<Schema>('uninote-libraries', 1, {
    upgrade(db) {
      db.createObjectStore('libraries', { keyPath: 'name' });
      db.createObjectStore('meta');
      db.createObjectStore('removals');
    },
  });

async function using<R>(work: (db: Awaited<ReturnType<typeof open>>) => Promise<R>): Promise<R> {
  const db = await open();
  try {
    return await work(db);
  } finally {
    db.close();
  }
}

export const listLibraries = (): Promise<LibraryEntry[]> =>
  using(async (db) => {
    const all = await db.getAll('libraries');
    return all.length ? all : [{ name: FIRST_LIBRARY, account: null }];
  });

/** The library to open when the app starts. */
export const currentLibrary = (): Promise<string> => using(async (db) => (await db.get('meta', 'current')) ?? FIRST_LIBRARY);

/** Takes effect when the app next starts, so reload after this. */
export const chooseLibrary = (name: string): Promise<void> =>
  using(async (db) => {
    const tx = db.transaction(['libraries', 'meta'], 'readwrite');
    const libraries = tx.objectStore('libraries');
    const before = (await tx.objectStore('meta').get('current')) ?? FIRST_LIBRARY;
    // The one being left must stay in the list, or nobody could find their way back to it.
    for (const one of [before, name]) if (!(await libraries.get(one))) await libraries.put({ name: one, account: null });
    await tx.objectStore('meta').put(name, 'current');
    await tx.done;
  });

export const linkLibrary = (name: string, account: LibraryEntry['account']): Promise<void> =>
  using(async (db) => {
    // Until now there was only the first library, which nobody needed to write down.
    if (name !== FIRST_LIBRARY && !(await db.count('libraries'))) await db.put('libraries', { name: FIRST_LIBRARY, account: null });
    await db.put('libraries', { name, account });
  });

/** Adds an empty library and returns its name. */
export async function newLibrary(account: LibraryEntry['account']): Promise<string> {
  const name = `${FIRST_LIBRARY}-${newId(8)}`;
  await linkLibrary(name, account);
  return name;
}

/**
 * Marks a library for deletion at the next start. If it is the one in use, an empty one with a new name
 * takes its place: a name is never used twice, so a slow deletion can never take newer work with it.
 */
export const removeLibrary = (name: string): Promise<void> =>
  using(async (db) => {
    const tx = db.transaction(['libraries', 'meta', 'removals'], 'readwrite');
    await tx.objectStore('removals').put(name, name);
    await tx.objectStore('libraries').delete(name);
    if (((await tx.objectStore('meta').get('current')) ?? FIRST_LIBRARY) === name) {
      const fresh = `${FIRST_LIBRARY}-${newId(8)}`;
      await tx.objectStore('libraries').put({ name: fresh, account: null });
      await tx.objectStore('meta').put(fresh, 'current');
    }
    await tx.done;
  });

/**
 * Deletes what `removeLibrary` marked. Call before opening the database. `also` removes what is kept for a library
 * somewhere else. Until that works too, it is tried again at each start.
 */
export async function finishRemovals(also?: (name: string) => Promise<unknown>): Promise<void> {
  await using(async (db) => {
    for (const name of await db.getAllKeys('removals')) {
      const cleared = await Promise.resolve(also?.(name)).then(() => true, () => false);
      // Other tabs close their connection when asked. One that does not must not stop the app opening.
      const gone = await new Promise<boolean>((resolve) => {
        const request = indexedDB.deleteDatabase(name);
        request.onsuccess = () => resolve(true);
        request.onerror = () => resolve(false);
        setTimeout(() => resolve(false), 3000);
      });
      if (!gone) continue;
      try {
        await (await navigator.storage.getDirectory()).removeEntry(libraryFolder(name), { recursive: true });
      } catch {
        // No private file storage here, or nothing was kept in it.
      }
      if (cleared) await db.delete('removals', name);
    }
  });
}
