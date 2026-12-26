import { type Database, type Query, watch } from '@uninote/core';
import { createContext, useContext, useEffect, useState } from 'react';

export const DatabaseContext = createContext<Database | null>(null);

export function useDb(): Database {
  const db = useContext(DatabaseContext);
  if (!db) throw new Error('useDb needs the database to be open');
  return db;
}

/**
 * Read from the database and stay up to date. Undefined until the first answer, and again when
 * `deps` change, so the previous paper's data never shows under the next one's name.
 *
 *   const notes = useLive((db) => db.notes.list({ where: { paperId } }), [paperId]);
 */
export function useLive<R>(query: Query<R>, deps: readonly unknown[]): R | undefined {
  const db = useDb();
  const [state, setState] = useState<{ deps: readonly unknown[]; value: R }>();
  const [error, setError] = useState<{ reason: unknown }>();
  useEffect(
    () => {
      setError(undefined);
      return watch(db, query, (value) => setState({ deps, value }), (reason) => setError({ reason }));
    },
    // `query` is covered by `deps`: the lint rule checks calls to useLive like any other hook.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [db, ...deps],
  );
  if (error) throw error.reason;
  const current = state && state.deps.length === deps.length && state.deps.every((d, i) => Object.is(d, deps[i]));
  return current ? state.value : undefined;
}
