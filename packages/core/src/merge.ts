import { type Hlc, isHlc, parseHlc } from './clock';
import type { TableName } from './schema';
import { TABLES } from './schema';

/**
 * How two versions of a record become one. Pure functions: no storage, no clock.
 *
 * Every field carries the stamp of the write that set it, and the newest stamp wins. The result
 * is the same whatever order changes arrive in, and applying a change twice does nothing.
 *
 * Fields marked `keepBoth` (note bodies) also carry a version vector: the latest stamp from each
 * device that went into the text. That tells "edited after seeing the other version" apart from
 * "edited at the same time". Only the second is a conflict, and then the losing text is returned
 * so that it can be saved as a copy.
 */

/** Latest stamp seen from each device. */
export type VersionVector = Record<string, Hlc>;

/** A record as stored and as sent between devices. */
export interface StoredRecord {
  id: string;
  updatedAt: Hlc;
  deviceId: string;
  deletedAt: Hlc | null;
  createdAt: number;
  /** Stamp of each field. */
  _s: Record<string, Hlc>;
  /** Version vectors, only for `keepBoth` fields. */
  _v?: Record<string, VersionVector>;
  [field: string]: unknown;
}

/** One write, as kept in the change log. `fields` holds only what was written. */
export interface Change {
  table: TableName;
  recordId: string;
  at: Hlc;
  fields: Record<string, unknown>;
  seen?: Record<string, VersionVector>;
  /** `SCHEMA_VERSION` of the app that wrote it. */
  schema: number;
}

export interface Conflict {
  table: TableName;
  recordId: string;
  field: string;
  /** Stamp of the text that lost. */
  at: Hlc;
  value: unknown;
}

export interface MergeResult {
  record: StoredRecord;
  changed: boolean;
  conflicts: Conflict[];
}

const RESERVED = new Set(['id', 'updatedAt', 'deviceId', '_s', '_v', '__proto__', 'constructor', 'prototype']);

export const keepBothFields = (table: TableName): readonly string[] =>
  (TABLES[table] as { keepBoth?: readonly string[] }).keepBoth ?? [];

export function mergeVectors(a: VersionVector = {}, b: VersionVector = {}): VersionVector {
  const out: VersionVector = { ...a };
  for (const [device, stamp] of Object.entries(b)) {
    const mine = out[device];
    if (!mine || stamp > mine) out[device] = stamp;
  }
  return out;
}

const includes = (vector: VersionVector | undefined, stamp: Hlc) => {
  const seen = vector?.[parseHlc(stamp).deviceId];
  return seen !== undefined && seen >= stamp;
};

/** Structural equality for plain JSON values. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every(
    (k) => Object.hasOwn(b, k) && sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
  );
}

export interface Incoming {
  fields: Record<string, unknown>;
  stampOf: (field: string) => Hlc | undefined;
  vectors?: Record<string, VersionVector> | undefined;
}

export function mergeInto(
  table: TableName,
  recordId: string,
  local: StoredRecord | undefined,
  incoming: Incoming,
): MergeResult {
  const record: StoredRecord = local
    ? { ...local, _s: { ...local._s }, ...(local._v ? { _v: { ...local._v } } : {}) }
    : { id: recordId, updatedAt: '', deviceId: '', deletedAt: null, createdAt: 0, _s: {} };
  const conflicts: Conflict[] = [];
  const careful = keepBothFields(table);
  let changed = false;

  for (const [field, value] of Object.entries(incoming.fields)) {
    if (RESERVED.has(field)) continue;
    const theirs = incoming.stampOf(field);
    if (!isHlc(theirs)) continue;
    const mine = record._s[field];
    if (mine === theirs) {
      // The same write. Two copies of one device can describe its history differently, so keep both.
      const joined = careful.includes(field) ? mergeVectors(record._v?.[field], incoming.vectors?.[field]) : undefined;
      if (joined && !sameValue(joined, record._v?.[field] ?? {})) {
        record._v = { ...record._v, [field]: joined };
        changed = true;
      }
      continue;
    }
    const theyWin = !mine || theirs > mine;

    if (careful.includes(field)) {
      const myVector = record._v?.[field];
      const theirVector = incoming.vectors?.[field];
      const known = includes(myVector, theirs);
      if (mine && !known && !includes(theirVector, mine) && !sameValue(record[field], value)) {
        conflicts.push(
          theyWin
            ? { table, recordId, field, at: mine, value: record[field] }
            : { table, recordId, field, at: theirs, value },
        );
      }
      const own = { [parseHlc(theirs).deviceId]: theirs };
      // The kept text's vector is only its own ancestry. The version that lost is not in it, so a
      // later edit built on the losing text is still seen as a conflict rather than quietly winning.
      if (theyWin) record._v = { ...record._v, [field]: mergeVectors(theirVector, own) };
    }

    if (theyWin) {
      record[field] = value;
      record._s[field] = theirs;
      if (theirs > record.updatedAt) {
        record.updatedAt = theirs;
        record.deviceId = parseHlc(theirs).deviceId;
      }
      changed = true;
    }
  }
  return { record: changed ? record : (local ?? record), changed, conflicts };
}

export function mergeChange(local: StoredRecord | undefined, change: Change): MergeResult {
  return mergeInto(change.table, change.recordId, local, {
    fields: change.fields,
    stampOf: () => change.at,
    vectors: change.seen,
  });
}

export function mergeRecord(table: TableName, local: StoredRecord | undefined, remote: StoredRecord): MergeResult {
  return mergeInto(table, remote.id, local, {
    fields: Object.fromEntries(Object.entries(remote).filter(([k]) => !RESERVED.has(k))),
    stampOf: (field) => remote._s[field],
    vectors: remote._v,
  });
}

/**
 * The change that saves the losing side of a conflict as its own note.
 *
 * Its id and stamp come only from the losing text, so every device that notices the same conflict
 * writes exactly the same copy, and a later delete of the copy is never undone by a slower device.
 * For the same reason the copy has no title or paper: look those up on the note in `conflictOf`.
 */
export function conflictCopy(conflict: Conflict, schema: number): Change {
  const at = conflict.at;
  return {
    table: 'notes',
    recordId: `conflict-${conflict.recordId}-${at}`,
    at,
    schema,
    fields: {
      body: conflict.value,
      conflictOf: conflict.recordId,
      deletedAt: null,
      createdAt: parseHlc(at).ms,
    },
    seen: { body: { [parseHlc(at).deviceId]: at } },
  };
}

/**
 * Someone typing offline sends a run of saves of the same note. Only the last matters, and judging
 * the earlier ones on their own would leave copies of half-typed drafts. This drops text from any
 * change that a later change in the batch was built on.
 */
export function dropSupersededText(changes: readonly Change[]): Change[] {
  const latest = new Map<string, VersionVector>();
  const out: Change[] = [];
  for (const change of [...changes].reverse()) {
    const fields = { ...change.fields };
    for (const field of keepBothFields(change.table)) {
      if (!(field in fields)) continue;
      const key = `${change.table}/${change.recordId}/${field}`;
      const later = latest.get(key);
      if (includes(later, change.at)) delete fields[field];
      latest.set(key, mergeVectors(later, change.seen?.[field]));
    }
    out.push({ ...change, fields });
  }
  return out.reverse();
}
