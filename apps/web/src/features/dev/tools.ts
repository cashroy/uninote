import { type Database, type FileStore, libraryFolder, listLibraries } from '@uninote/core';

/**
 * Development only: this file is not in a production build. In the browser console:
 *   uninoteDev.seed()   fill an empty library with invented papers
 *   uninoteDev.wipe()   delete everything stored by this address and start again
 */
export function installDevTools(db: Database, files: FileStore) {
  const seed = async () => {
    const { seedDemo } = await import('@uninote/core/demo');
    const done = await seedDemo(db);
    if (done) location.assign('/app/');
    return done ? 'Demo data added.' : 'There are papers already. Run uninoteDev.wipe() first.';
  };
  const wipe = async () => {
    db.close();
    const names = (await listLibraries()).map((l) => l.name);
    localStorage.clear();
    const root = await navigator.storage.getDirectory();
    for (const name of new Set([db.idb.name, ...names])) {
      indexedDB.deleteDatabase(name);
      await root.removeEntry(libraryFolder(name), { recursive: true }).catch(() => undefined);
    }
    indexedDB.deleteDatabase('uninote-libraries');
    location.assign('/app/');
  };
  Object.assign(window, { uninoteDev: { db, files, seed, wipe } });
}
