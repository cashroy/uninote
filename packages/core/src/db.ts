import { type IDBPDatabase, type IDBPObjectStore, type IDBPTransaction, openDB } from 'idb';
import { type Hlc, isHlc, maxHlc, nextHlc, parseHlc } from './clock';
import { newId } from './ids';
import {
  type Change, type Conflict, conflictCopy, dropSupersededText, keepBothFields, mergeChange, mergeRecord, type MergeResult,
  mergeVectors, sameValue, type StoredRecord, type VersionVector,
} from './merge';
import { type Migration, MIGRATIONS, runMigrations } from './migrations';
import { type NewRecord, type Patch, type TableName, TABLE_NAMES, TABLES, type Tables, isTableName } from './schema';

type IndexOf<T extends TableName> = (typeof TABLES)[T]['indexes'][number];
type Key = string | number;

export interface ListOptions<T extends TableName> {
  /** Match on indexed fields. `null` works too, e.g. `{ paperId: null }`. For a list, give one value it holds. */
  where?: { [K in IndexOf<T> & keyof Tables[T]]?: Tables[T][K] extends readonly (infer One)[] ? One : Tables[T][K] };
  /** Both ends included. Records where the field is null never match. */
  range?: { field: IndexOf<T>; from?: Key; to?: Key };
  /** Deleted records are left out unless asked for. */
  deleted?: 'exclude' | 'include' | 'only';
}

export interface ReadTable<T extends TableName> {
  /** Undefined when missing or deleted, unless `deleted: 'include'`. */
  get(id: string, options?: { deleted?: 'include' }): Promise<Tables[T] | undefined>;
  list(options?: ListOptions<T>): Promise<Tables[T][]>;
}

export interface WriteTable<T extends TableName> extends ReadTable<T> {
  create(data: NewRecord<T>): Promise<Tables[T]>;
  /** Change some fields. Pass a function to work from the current values safely. */
  update(id: string, patch: Patch<T> | ((current: Tables[T]) => Patch<T>)): Promise<Tables[T]>;
  /** Update it, or create it with this id if there is none. A deleted record comes back. */
  put(id: string, data: Omit<NewRecord<T>, 'id'>): Promise<Tables[T]>;
  /** Leaves a tombstone. Undo with `restore`. */
  remove(id: string): Promise<void>;
  restore(id: string): Promise<void>;
}

export type Reader = { readonly [T in TableName]: ReadTable<T> };
export type Writer = { readonly [T in TableName]: WriteTable<T> };

export interface LoggedChange extends Change {
  /** Position in this device's log. Goes up, may skip numbers. */
  seq: number;
}

export interface Snapshot {
  schema: number;
  deviceId: string;
  /** The snapshot includes every local change up to and including this one. */
  seq: number;
  clock: Hlc | null;
  tables: Partial<Record<TableName, StoredRecord[]>>;
}

export interface ApplyResult {
  applied: number;
  conflicts: Conflict[];
  /** Changes for tables this version does not know. Read them again after an app update. */
  unknown: number;
}

export class RecordNotFoundError extends Error {
  constructor(table: string, id: string) {
    super(`No record ${id} in ${table}`);
    this.name = 'RecordNotFoundError';
  }
}

/** The library on this device was written by a newer version of the app. */
export class NewerDatabaseError extends Error {
  constructor() {
    super('This library was last opened by a newer version of UniNote. Update the app to open it.');
    this.name = 'NewerDatabaseError';
  }
}

export interface OpenOptions {
  name?: string;
  now?: () => number;
  /** Called when another tab needs to upgrade the database. This connection is closed first. */
  onOutdated?: () => void;
  migrations?: readonly Migration[];
}

type Stores = string[];
type AnyTx<M extends IDBTransactionMode> = IDBPTransaction<unknown, Stores, M>;
type AnyStore = IDBPObjectStore<unknown, Stores, string, IDBTransactionMode>;

function assertPlain(value: unknown, path: string): void {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
  if (typeof value === 'number' && Number.isFinite(value)) return;
  if (Array.isArray(value)) return value.forEach((v, i) => assertPlain(v, `${path}[${i}]`));
  if (typeof value === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    for (const [k, v] of Object.entries(value)) assertPlain(v, `${path}.${k}`);
    return;
  }
  throw new TypeError(`${path} cannot be stored. Records hold plain JSON values only.`);
}

/** Drops undefined, so `{ a: undefined }` means "not given" rather than "clear it". Use null to clear. */
function clean(table: string, data: object): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined) continue;
    assertPlain(v, `${table}.${k}`);
    out[k] = v;
  }
  return out;
}

function toPublic<T extends TableName>(table: T, stored: StoredRecord): Tables[T] {
  const { _s, _v, ...rest } = stored;
  return { ...TABLES[table].defaults, ...rest } as unknown as Tables[T];
}

/**
 * Sync can deliver an edit before the record it belongs to. Until the rest arrives the record has
 * no createdAt stamp, and it is kept but not shown.
 */
const isWhole = (r: StoredRecord) => r._s.createdAt !== undefined;

async function getRecord<T extends TableName>(table: T, store: AnyStore, id: string, includeDeleted: boolean) {
  const found = (await store.get(id)) as StoredRecord | undefined;
  return found && isWhole(found) && (includeDeleted || !found.deletedAt) ? toPublic(table, found) : undefined;
}

async function listRecords<T extends TableName>(table: T, store: AnyStore, options: ListOptions<T> = {}): Promise<Tables[T][]> {
  const { where = {}, range, deleted = 'exclude' } = options;
  const wanted = Object.entries(where).filter(([, v]) => v !== undefined);
  // IndexedDB cannot index null or booleans, so those are only filtered.
  const indexed = wanted.find(([, v]) => typeof v === 'string' || typeof v === 'number');

  let rows: StoredRecord[];
  if (range) {
    const { from, to } = range;
    if (from !== undefined && to !== undefined && from > to) return [];
    const keys =
      from !== undefined && to !== undefined ? IDBKeyRange.bound(from, to)
      : from !== undefined ? IDBKeyRange.lowerBound(from)
      : to !== undefined ? IDBKeyRange.upperBound(to)
      : undefined;
    rows = await store.index(range.field as string).getAll(keys);
  } else if (indexed) {
    rows = await store.index(indexed[0]).getAll(indexed[1] as Key);
  } else {
    rows = await store.getAll();
  }

  return rows
    .filter(isWhole)
    .filter((r) => (deleted === 'include' ? true : deleted === 'only' ? !!r.deletedAt : !r.deletedAt))
    .map((r) => toPublic(table, r))
    .filter((r) => wanted.every(([k, v]) => {
      const has = (r as unknown as Record<string, unknown>)[k];
      return Array.isArray(has) ? has.includes(v) : has === v;
    }));
}

function perTable<V>(make: <T extends TableName>(table: T) => V): Record<TableName, V> {
  return Object.fromEntries(TABLE_NAMES.map((t) => [t, make(t)])) as Record<TableName, V>;
}

type Listener = (tables: ReadonlySet<TableName>) => void;

/**
 * The local library. Reads and writes go to IndexedDB on this device and never wait for a network.
 *
 *   await db.papers.create({ name: 'COMPX101' });
 *   await db.write(async (tx) => { ...several writes that land together... });
 */
// The table properties (`db.papers` and so on) are declared by the interface below and set in the constructor.
// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging
export class Database {
  private currentDevice: string;
  readonly schema: number;
  /** Device-only storage. Never synced. */
  readonly local: LocalStore;
  /** For sync only. Features should not need this. */
  readonly log: ChangeLog;

  /** @internal */ readonly idb: IDBPDatabase;
  private readonly now: () => number;
  private readonly listeners = new Set<Listener>();
  private readonly channel: BroadcastChannel | null;

  /** @internal */
  constructor(idb: IDBPDatabase, deviceId: string, now: () => number) {
    this.idb = idb;
    this.currentDevice = deviceId;
    this.schema = idb.version;
    this.now = now;
    this.local = new LocalStore(idb);
    this.log = new ChangeLog(this);
    this.channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(`uninote-db:${idb.name}`);
    if (this.channel) {
      this.channel.onmessage = (event: MessageEvent<TableName[]>) => this.notify(new Set(event.data));
      // Keeps Node from waiting on the channel in tests. Browsers have no unref.
      (this.channel as { unref?: () => void }).unref?.();
    }
    Object.assign(
      this,
      perTable((table) => ({
        get: (id: string, o?: { deleted?: 'include' }) =>
          getRecord(table, idb.transaction(table).store as unknown as AnyStore, id, o?.deleted === 'include'),
        list: (o?: ListOptions<TableName>) =>
          listRecords(table, idb.transaction(table).store as unknown as AnyStore, o as ListOptions<typeof table>),
        create: (data: never) => this.write((tx) => tx[table].create(data)),
        update: (id: string, patch: never) => this.write((tx) => tx[table].update(id, patch)),
        put: (id: string, data: never) => this.write((tx) => tx[table].put(id, data)),
        remove: (id: string) => this.write((tx) => tx[table].remove(id)),
        restore: (id: string) => this.write((tx) => tx[table].restore(id)),
      })),
    );
  }

  /** Who writes here. Only changes when sync finds another copy of this library using the same id. */
  get deviceId(): string {
    return this.currentDevice;
  }

  /**
   * Several reads and writes as one: all of them land, or none do.
   * Inside, only await calls on `tx`. Awaiting anything else (fetch, hashing) ends it early.
   */
  async write<R>(work: (tx: Writer) => Promise<R>): Promise<R> {
    return this.mutate(async ({ tx, touched, tick, clock }) => {
      const log = tx.objectStore('_changes');

      const save = async (table: TableName, id: string, local: StoredRecord | undefined, fields: Record<string, unknown>) => {
        const at = tick();
        const change: Change = { table, recordId: id, at, fields, schema: this.schema };
        for (const field of keepBothFields(table)) {
          if (!(field in fields)) continue;
          // Editing here means having seen the version shown here.
          change.seen = { ...change.seen, [field]: mergeVectors(local?._v?.[field], { [this.deviceId]: at }) };
        }
        const { record } = mergeChange(local, change);
        await tx.objectStore(table).put(record);
        await log.add(change);
        touched.add(table);
        return record;
      };

      const writer = perTable((table) => {
        const store = tx.objectStore(table) as unknown as AnyStore;
        const load = (id: string) => store.get(id) as Promise<StoredRecord | undefined>;
        const need = async (id: string) => {
          const found = await load(id);
          if (!found) throw new RecordNotFoundError(table, id);
          return found;
        };
        const insert = (id: string, existing: StoredRecord | undefined, data: Record<string, unknown>) =>
          save(table, id, existing, {
            ...TABLES[table].defaults,
            ...data,
            createdAt: existing && isWhole(existing) ? existing.createdAt : this.now(),
            deletedAt: null,
          });
        const change = async (current: StoredRecord, patch: object) => {
          const fields = Object.fromEntries(
            Object.entries(clean(table, patch)).filter(([k, v]) => !sameValue(current[k], v)),
          );
          return Object.keys(fields).length ? save(table, current.id, current, fields) : current;
        };
        return {
          get: (id: string, o?: { deleted?: 'include' }) => getRecord(table, store, id, o?.deleted === 'include'),
          list: (o?: ListOptions<TableName>) => listRecords(table, store, o as ListOptions<typeof table>),
          async create(input: { id?: string }) {
            const { id = newId(), ...data } = input;
            const existing = await load(id);
            // One that is only half here, because sync brought an edit before the record itself, is not in the way.
            if (existing && isWhole(existing) && !existing.deletedAt) throw new Error(`${table} ${id} already exists`);
            return toPublic(table, await insert(id, existing, clean(table, data)));
          },
          async update(id: string, patch: object | ((current: unknown) => object)) {
            const current = await need(id);
            return toPublic(
              table,
              await change(current, typeof patch === 'function' ? patch(toPublic(table, current)) : patch),
            );
          },
          async put(id: string, data: object) {
            const existing = await load(id);
            if (!existing) return toPublic(table, await insert(id, undefined, clean(table, data)));
            return toPublic(table, await change(existing, { ...data, deletedAt: null }));
          },
          async remove(id: string) {
            const current = await need(id);
            if (!current.deletedAt) await save(table, id, current, { deletedAt: clock.peek() });
          },
          async restore(id: string) {
            const current = await need(id);
            if (current.deletedAt) await save(table, id, current, { deletedAt: null });
          },
        };
      }) as unknown as Writer;

      return work(writer);
    });
  }

  /** Merge changes made on other devices. Safe to repeat, in any order. */
  async applyChanges(changes: readonly Change[]): Promise<ApplyResult> {
    return this.applyRemote(
      dropSupersededText(changes.filter((c) => isTableName(c.table))).map((change) => ({
        table: change.table,
        id: change.recordId,
        stamps: [change.at],
        merge: (local) => mergeChange(local, change),
      })),
      changes.filter((c) => !isTableName(c.table)).length,
    );
  }

  /** Merge another device's snapshot. Never removes anything that is only here. */
  async applySnapshot(snapshot: Pick<Snapshot, 'tables'>): Promise<ApplyResult> {
    let unknown = 0;
    const work: RemoteWork[] = [];
    for (const [table, records] of Object.entries(snapshot.tables)) {
      if (!isTableName(table)) {
        unknown += records?.length ?? 0;
        continue;
      }
      for (const record of records ?? []) {
        work.push({
          table,
          id: record.id,
          stamps: Object.values(record._s),
          merge: (local) => mergeRecord(table, local, record),
        });
      }
    }
    return this.applyRemote(work, unknown);
  }

  private applyRemote(work: readonly RemoteWork[], unknown: number): Promise<ApplyResult> {
    return this.mutate(async ({ tx, touched, clock }) => {
      const result: ApplyResult = { applied: 0, conflicts: [], unknown };
      for (const { table, id, stamps, merge } of work) {
        const store = tx.objectStore(table);
        const merged = merge((await store.get(id)) as StoredRecord | undefined);
        for (const stamp of stamps) if (isHlc(stamp)) clock.see(stamp);
        if (merged.changed) {
          await store.put(merged.record);
          touched.add(table);
          result.applied++;
        }
        for (const conflict of merged.conflicts) {
          const copy = conflictCopy(conflict, this.schema);
          const notes = tx.objectStore('notes');
          const saved = mergeChange((await notes.get(copy.recordId)) as StoredRecord | undefined, copy);
          if (!saved.changed) continue;
          await notes.put(saved.record);
          await tx.objectStore('_changes').add(copy);
          touched.add('notes');
          result.conflicts.push(conflict);
        }
      }
      return result;
    });
  }

  /** @internal See `ChangeLog.changeDevice`. */
  async changeDevice(after: Hlc | null): Promise<string> {
    return this.mutate(async ({ tx }) => {
      const old = this.deviceId;
      const fresh = newId(12);
      const mine = (stamp: Hlc) => isHlc(stamp) && parseHlc(stamp).deviceId === old && (!after || stamp > after);
      const restamp = (stamp: Hlc) => (mine(stamp) ? stamp.slice(0, -old.length) + fresh : stamp);
      const vector = (v: VersionVector): VersionVector => {
        const seen = v[old];
        if (!seen || !mine(seen)) return v;
        const { [old]: _, ...rest } = v;
        return { ...rest, ...(after ? { [old]: after } : {}), [fresh]: restamp(seen) };
      };
      const vectors = (all: Record<string, VersionVector>) => Object.fromEntries(Object.entries(all).map(([k, v]) => [k, vector(v)]));
      for (const table of TABLE_NAMES) {
        const store = tx.objectStore(table);
        // A page at a time: a library with a lot of handwriting may not fit in memory at once.
        for (let after: string | null = null; ; ) {
          const page = (await store.getAll(after === null ? null : IDBKeyRange.lowerBound(after, true), 100)) as StoredRecord[];
          for (const record of page) {
            if (!Object.values(record._s).some(mine) && !Object.values(record._v ?? {}).some((v) => v[old] && mine(v[old]))) continue;
            const updatedAt = restamp(record.updatedAt);
            await store.put({
              ...record,
              updatedAt,
              deviceId: isHlc(updatedAt) ? parseHlc(updatedAt).deviceId : record.deviceId,
              _s: Object.fromEntries(Object.entries(record._s).map(([k, v]) => [k, restamp(v)])),
              ...(record._v ? { _v: vectors(record._v) } : {}),
            });
          }
          if (page.length < 100) break;
          after = page.at(-1)!.id;
        }
      }
      const log = tx.objectStore('_changes');
      for (let after = 0; ; ) {
        const page = (await log.getAll(IDBKeyRange.lowerBound(after, true), 100)) as LoggedChange[];
        for (const change of page) {
          await log.put({ ...change, at: restamp(change.at), ...(change.seen ? { seen: vectors(change.seen) } : {}) });
        }
        if (page.length < 100) break;
        after = page.at(-1)!.seq;
      }
      await tx.objectStore('_meta').put(fresh, 'deviceId');
      this.currentDevice = fresh;
      return fresh;
    });
  }

  private async mutate<R>(
    work: (context: { tx: AnyTx<'readwrite'>; touched: Set<TableName>; tick: () => Hlc; clock: Clock }) => Promise<R>,
  ): Promise<R> {
    // Every write shares the clock row, so writes from two tabs queue up and never reuse a stamp.
    const tx = this.idb.transaction([...TABLE_NAMES, '_changes', '_meta'], 'readwrite') as AnyTx<'readwrite'>;
    const done = tx.done.then(
      () => null,
      (error: unknown) => error ?? new Error('The write was cancelled'),
    );
    const touched = new Set<TableName>();
    let value: R;
    try {
      const meta = tx.objectStore('_meta');
      // Read every time, because sync in another tab may have given this library a new id.
      this.currentDevice = ((await meta.get('deviceId')) as string | undefined) ?? this.currentDevice;
      const start = ((await meta.get('clock')) as Hlc | undefined) ?? null;
      const clock = new Clock(start, this.deviceId, this.now);
      value = await work({ tx, touched, tick: () => clock.tick(), clock });
      if (clock.last && clock.last !== start) await meta.put(clock.last, 'clock');
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // Already finished or aborted.
      }
      const failure = await done;
      // When storage itself failed (say, the disk is full), that reason is more useful than "aborted".
      throw (error as Error)?.name === 'AbortError' && failure ? failure : error;
    }
    const failure = await done;
    if (failure) throw failure;
    if (touched.size) {
      this.notify(touched);
      this.channel?.postMessage([...touched]);
    }
    return value;
  }

  /** Called after any write that touched data, including from other tabs and from sync. */
  onChange(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(tables: ReadonlySet<TableName>) {
    for (const listener of [...this.listeners]) listener(tables);
  }

  close() {
    this.listeners.clear();
    this.channel?.close();
    this.idb.close();
  }
}

// eslint-disable-next-line @typescript-eslint/no-empty-object-type, @typescript-eslint/no-unsafe-declaration-merging
export interface Database extends Writer {}

interface RemoteWork {
  table: TableName;
  id: string;
  stamps: Hlc[];
  merge: (local: StoredRecord | undefined) => MergeResult;
}

class Clock {
  last: Hlc | null;
  private readonly deviceId: string;
  private readonly now: () => number;
  constructor(last: Hlc | null, deviceId: string, now: () => number) {
    this.last = last;
    this.deviceId = deviceId;
    this.now = now;
  }
  peek(): Hlc {
    return nextHlc(this.last, this.deviceId, this.now());
  }
  tick(): Hlc {
    return (this.last = this.peek());
  }
  see(stamp: Hlc) {
    this.last = maxHlc(this.last, stamp);
  }
}

/** Reads and trims this device's own change log. */
class ChangeLog {
  private readonly db: Database;
  constructor(db: Database) {
    this.db = db;
  }

  /** Changes after `seq`, oldest first. */
  async since(seq: number, limit?: number): Promise<LoggedChange[]> {
    return (await this.db.idb.getAll('_changes', IDBKeyRange.lowerBound(seq, true), limit)) as LoggedChange[];
  }

  /** Every record with its stamps, matched to a position in the log. */
  async snapshot(): Promise<Snapshot> {
    const tx = this.db.idb.transaction([...TABLE_NAMES, '_changes', '_meta']);
    const cursor = await tx.objectStore('_changes').openKeyCursor(null, 'prev');
    const trimmed = ((await tx.objectStore('_meta').get('trimmed')) as number | undefined) ?? 0;
    const tables: Snapshot['tables'] = {};
    for (const name of TABLE_NAMES) tables[name] = (await tx.objectStore(name).getAll()) as StoredRecord[];
    return {
      schema: this.db.schema,
      deviceId: ((await tx.objectStore('_meta').get('deviceId')) as string | undefined) ?? this.db.deviceId,
      seq: Math.max(cursor ? Number(cursor.key) : 0, trimmed),
      clock: ((await tx.objectStore('_meta').get('clock')) as Hlc | undefined) ?? null,
      tables,
    };
  }

  /** Where the log has got to, and the latest stamp seen. */
  async position(): Promise<Pick<Snapshot, 'seq' | 'clock'>> {
    const tx = this.db.idb.transaction(['_changes', '_meta']);
    const cursor = await tx.objectStore('_changes').openKeyCursor(null, 'prev');
    const trimmed = ((await tx.objectStore('_meta').get('trimmed')) as number | undefined) ?? 0;
    return { seq: Math.max(cursor ? Number(cursor.key) : 0, trimmed), clock: ((await tx.objectStore('_meta').get('clock')) as Hlc | undefined) ?? null };
  }

  /** Every table that syncs. */
  tables(): readonly TableName[] {
    return TABLE_NAMES;
  }

  /** Records with their stamps, deleted ones too, in order of id. For reading a library that may not fit in memory. */
  async page(table: TableName, after: string | null, limit: number): Promise<StoredRecord[]> {
    return (await this.db.idb.getAll(table, after === null ? null : IDBKeyRange.lowerBound(after, true), limit)) as StoredRecord[];
  }

  /** The same, for chosen records, in the order asked. */
  async read(wanted: readonly { table: TableName; id: string }[]): Promise<(StoredRecord | undefined)[]> {
    if (!wanted.length) return [];
    const tx = this.db.idb.transaction([...new Set(wanted.map((w) => w.table))]);
    return Promise.all(wanted.map(({ table, id }) => tx.objectStore(table).get(id) as Promise<StoredRecord | undefined>));
  }

  /** Forget changes up to `seq`. Only once a snapshot that includes them is safely stored elsewhere. */
  async trim(seq: number): Promise<void> {
    const tx = this.db.idb.transaction(['_changes', '_meta'], 'readwrite');
    await tx.objectStore('_changes').delete(IDBKeyRange.upperBound(seq));
    await tx.objectStore('_meta').put(seq, 'trimmed');
    await tx.done;
  }

  /**
   * Take a new device id, because another copy of this library (a restored backup, a cloned computer)
   * is writing with the same one. Everything written here after `after`, the last stamp both copies
   * share, is stamped again as the new device. Without that, one copy's edit would look as if it had
   * seen the other's, and would replace it without keeping both. Returns the new id.
   */
  changeDevice(after: Hlc | null): Promise<string> {
    return this.db.changeDevice(after);
  }
}

/**
 * Storage that stays on this device: sync cursors, the search index, API keys, window state.
 * Entries are grouped by area, e.g. `db.local.set('sync', 'cursor', 12)`.
 * API keys: web only. The desktop app keeps secrets in the system's own secure storage.
 */
class LocalStore {
  private readonly idb: IDBPDatabase;
  constructor(idb: IDBPDatabase) {
    this.idb = idb;
  }
  async get<V>(area: string, key: string): Promise<V | undefined> {
    return (await this.idb.get('_local', [area, key])) as V | undefined;
  }
  async set(area: string, key: string, value: unknown): Promise<void> {
    await this.idb.put('_local', value, [area, key]);
  }
  async remove(area: string, key: string): Promise<void> {
    await this.idb.delete('_local', [area, key]);
  }
  /** Several entries in one go: all of them land, or none do. An undefined value removes the entry. */
  async setMany(entries: readonly (readonly [area: string, key: string, value: unknown])[]): Promise<void> {
    const tx = this.idb.transaction('_local', 'readwrite');
    for (const [area, key, value] of entries) {
      void (value === undefined ? tx.store.delete([area, key]) : tx.store.put(value, [area, key])).catch(() => undefined);
    }
    await tx.done;
  }
  async getMany<V>(area: string, keys: readonly string[]): Promise<(V | undefined)[]> {
    const tx = this.idb.transaction('_local');
    return Promise.all(keys.map((key) => tx.store.get([area, key]) as Promise<V | undefined>));
  }
  async entries<V>(area: string): Promise<[key: string, value: V][]> {
    const range = IDBKeyRange.bound([area], [area, []]);
    const tx = this.idb.transaction('_local');
    const [keys, values] = await Promise.all([tx.store.getAllKeys(range), tx.store.getAll(range)]);
    return keys.map((k, i) => [(k as [string, string])[1], values[i] as V]);
  }
  async clear(area: string): Promise<void> {
    await this.idb.delete('_local', IDBKeyRange.bound([area], [area, []]));
  }
}

export type { ChangeLog, LocalStore };

export async function openDatabase(options: OpenOptions = {}): Promise<Database> {
  const { name = 'uninote', now = Date.now, onOutdated, migrations = MIGRATIONS } = options;
  const version = migrations[migrations.length - 1]!.version;
  let idb: IDBPDatabase;
  let migrationError: unknown;
  try {
    idb = await openDB(name, version, {
      async upgrade(upgrading, from, _to, tx) {
        try {
          await runMigrations(upgrading, tx, from, migrations);
        } catch (error) {
          // Undo the whole upgrade: a half-changed library must never be kept.
          migrationError = error;
          tx.done.catch(() => undefined);
          tx.abort();
        }
      },
      blocking: () => {
        idb.close();
        onOutdated?.();
      },
    });
  } catch (error) {
    if ((error as Error)?.name === 'VersionError') throw new NewerDatabaseError();
    throw migrationError ?? error;
  }
  const tx = idb.transaction('_meta', 'readwrite');
  let deviceId = (await tx.store.get('deviceId')) as string | undefined;
  if (!deviceId) {
    deviceId = newId(12);
    await tx.store.put(deviceId, 'deviceId');
  }
  await tx.done;
  return new Database(idb, deviceId, now);
}
