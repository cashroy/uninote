import type { Database, Reader } from './db';
import { type TableName, TABLE_NAMES } from './schema';

export type Query<R> = (db: Reader) => Promise<R>;

/**
 * Runs `query` now and again whenever a table it read changes, on this tab, another tab or by sync.
 * The tables are noticed as the query touches them, so there is nothing to declare.
 */
export function watch<R>(
  db: Database,
  query: Query<R>,
  onValue: (value: R) => void,
  onError: (error: unknown) => void = (e) => console.error(e),
): () => void {
  let used = new Set<TableName>();
  let run = 0;
  let stopped = false;
  let queued = false;

  const execute = async () => {
    const mine = ++run;
    const touched = new Set<TableName>();
    const reader = {} as Record<TableName, unknown>;
    for (const table of TABLE_NAMES) {
      Object.defineProperty(reader, table, {
        get() {
          touched.add(table);
          // Added straight away too, so a write that lands mid-query runs it again.
          used.add(table);
          return db[table];
        },
      });
    }
    try {
      const value = await query(reader as Reader);
      if (stopped || mine !== run) return;
      used = touched;
      onValue(value);
    } catch (error) {
      if (!stopped && mine === run) onError(error);
    }
  };

  const unsubscribe = db.onChange((tables) => {
    if (queued || ![...tables].some((t) => used.has(t))) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      if (!stopped) void execute();
    });
  });
  void execute();
  return () => {
    stopped = true;
    unsubscribe();
  };
}
