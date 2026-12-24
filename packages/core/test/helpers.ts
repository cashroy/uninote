import 'fake-indexeddb/auto';
import { type Database, newId, openDatabase, type OpenOptions } from '../src/index';

/** A clock that moves only when told to. */
export function fakeTime(start = Date.UTC(2027, 2, 1)) {
  let at = start;
  return { now: () => at, set: (ms: number) => void (at = ms), forward: (ms: number) => void (at += ms) };
}

export const device = (options: OpenOptions = {}): Promise<Database> => openDatabase({ name: `test-${newId()}`, ...options });

/** Send everything `from` has logged since `after` to `to`. Returns the new position. */
export async function send(from: Database, to: Database, after = 0) {
  const changes = await from.log.since(after);
  const result = await to.applyChanges(changes);
  return { result, seq: changes.at(-1)?.seq ?? after };
}
