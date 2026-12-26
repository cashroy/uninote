import { type Database, hashBlob, isTableName, type StoredRecord, type TableName } from '@uninote/core';
import { squeeze, UnreadableFileError } from './format';

/**
 * A snapshot is cut into parts, so that a small change never sends the whole library again.
 *
 * How it is cut depends only on the records. So a part whose records have not changed comes out the same
 * next time and is not sent again, and two devices in step cut the same parts and can share them.
 *
 * - Large records are kept apart from small ones. Large ones (handwriting, long notes) seldom change once
 *   finished, and small ones (tasks, card schedules) often do: a small edit must not drag large ones along.
 * - Within each, records are in the order they were made. New work goes at the end, and leaves the rest alone.
 * - A part ends where a record's id says so, not after a fixed number, so that a record that grows or arrives
 *   late only changes the parts near it.
 */

/** One part, as a manifest points to it. */
export interface PartRef {
  /** Its file in Drive, which another device may have written. */
  id: string;
  /** SHA-256 of what is in it, before compression. */
  hash: string;
  bytes: number;
}

export interface Part {
  hash: string;
  text: string;
  tables: string[];
}

interface Entry {
  table: TableName;
  id: string;
  at: number;
  size: number;
}

/** Characters in one record as JSON, from which it counts as large. */
const LARGE = 4096;
/** Characters, and how many records on average before an id says stop. */
const CUT = {
  small: { min: 64 * 1024, max: 512 * 1024, every: 256 },
  large: { min: 512 * 1024, max: 2 * 1024 * 1024, every: 16 },
};
const PAGE = 100;
const APPLY = { records: 100, characters: 512 * 1024 };

const sorted = <V>(o: Record<string, V>): Record<string, V> => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

/** The same record gives the same text on every device, whatever order its fields arrived in. */
function toLine(table: string, record: StoredRecord): string {
  const { _s, _v, ...fields } = record;
  return JSON.stringify([
    table,
    { ...sorted(fields), _s: sorted(_s), ...(_v ? { _v: sorted(Object.fromEntries(Object.entries(_v).map(([k, v]) => [k, sorted(v)]))) } : {}) },
  ]);
}

/** Spreads ids evenly. It only has to be the same everywhere, not secret. */
function scatter(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h ^ (h >>> 15)) >>> 0;
}

function cut(entries: Entry[], { min, max, every }: (typeof CUT)['small'], scale: number): Entry[][] {
  const groups: Entry[][] = [];
  let group: Entry[] = [];
  let size = 0;
  const end = () => {
    if (group.length) groups.push(group);
    group = [];
    size = 0;
  };
  for (const entry of entries) {
    if (size + entry.size > max * scale) end();
    group.push(entry);
    size += entry.size;
    if (size >= min * scale && scatter(entry.id) % Math.max(1, Math.round(every * scale)) === 0) end();
  }
  end();
  return groups;
}

/** Every record here, a part at a time. Only one part is in memory at once. `scale` makes them smaller, for tests. */
export async function* partsOf(db: Database, scale = 1): AsyncGenerator<Part> {
  const small: Entry[] = [];
  const large: Entry[] = [];
  for (const table of db.log.tables()) {
    for (let after: string | null = null; ; ) {
      const page = await db.log.page(table, after, PAGE);
      for (const record of page) {
        const size = toLine(table, record).length;
        (size >= LARGE * scale ? large : small).push({ table, id: record.id, at: Number(record.createdAt) || 0, size });
      }
      if (page.length < PAGE) break;
      after = page.at(-1)!.id;
    }
  }
  const order = (a: Entry, b: Entry) => a.at - b.at || (a.table < b.table ? -1 : a.table > b.table ? 1 : a.id < b.id ? -1 : 1);
  for (const [entries, how] of [[small, CUT.small], [large, CUT.large]] as const) {
    for (const group of cut(entries.sort(order), how, scale)) {
      const lines: string[] = [];
      for (let i = 0; i < group.length; i += PAGE) {
        const some = group.slice(i, i + PAGE);
        const records = await db.log.read(some);
        for (const [k, record] of records.entries()) if (record) lines.push(toLine(some[k]!.table, record));
      }
      const text = lines.join('\n');
      yield { hash: await hashBlob(new Blob([text])), text, tables: [...new Set(group.map((e) => e.table))] };
    }
  }
}

/** Merges a downloaded part, a little at a time so that the page stays responsive. */
export async function applyPart(db: Database, packed: Blob, hash: string): Promise<{ applied: number; conflicts: number; unknown: number }> {
  let raw: Blob;
  try {
    raw = await squeeze(packed.stream(), new DecompressionStream('gzip'));
  } catch {
    throw new UnreadableFileError('damaged');
  }
  // Checked before anything is merged, so a part is either exactly what was meant or not used at all.
  if ((await hashBlob(raw)) !== hash) throw new UnreadableFileError('unexpected contents');
  const text = await raw.text();
  const result = { applied: 0, conflicts: 0, unknown: 0 };
  let tables: Partial<Record<TableName, StoredRecord[]>> = {};
  let records = 0;
  let characters = 0;
  const flush = async () => {
    if (!records) return;
    const done = await db.applySnapshot({ tables });
    result.applied += done.applied;
    result.conflicts += done.conflicts.length;
    tables = {};
    records = characters = 0;
  };
  for (let at = 0; at < text.length; ) {
    const stop = text.indexOf('\n', at);
    const end = stop < 0 ? text.length : stop;
    const [table, record] = readLine(text.slice(at, end));
    if (isTableName(table)) {
      (tables[table] ??= []).push(record);
      records++;
      characters += end - at;
    } else {
      result.unknown++;
    }
    at = end + 1;
    if (records >= APPLY.records || characters >= APPLY.characters) await flush();
  }
  await flush();
  return result;
}

function readLine(line: string): [string, StoredRecord] {
  let entry: unknown;
  try {
    entry = JSON.parse(line);
  } catch {
    throw new UnreadableFileError('unexpected records');
  }
  const [table, record] = (Array.isArray(entry) ? entry : []) as [unknown, Partial<StoredRecord> | undefined];
  if (typeof table !== 'string' || typeof record?.id !== 'string' || typeof record._s !== 'object' || !record._s) throw new UnreadableFileError('unexpected records');
  return [table, record as StoredRecord];
}
