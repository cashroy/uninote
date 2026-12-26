import type { Database } from '@uninote/core';

let current: Database | undefined;

/** For code outside React, such as `ask.find`. Components use `useDb()`. */
export function openDb(): Database {
  if (!current) throw new Error('The database is not open yet');
  return current;
}
export const setOpenDb = (db: Database) => void (current = db);
