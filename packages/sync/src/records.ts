import { type Change, type Database, dropSupersededText, hashBlob, type Hlc, isTableName, type LoggedChange, parseHlc } from '@uninote/core';
import type { Drive, DriveFile } from './drive';
import { SyncError } from './errors';
import { FORMAT, type Manifest, newNonce, pack, type RecordFile, UnreadableFileError, unpack } from './format';
import { applyPart, type Part, type PartRef, partsOf } from './parts';
import { freshState, type OwnFile, type State } from './state';

/**
 * Records, in Drive's hidden app folder.
 *
 * Each device writes files that only it writes, and never changes one: it adds a `log` file for each
 * batch of changes, and now and then a `snapshot` of everything that replaces its older files. Every
 * device reads all the files of all the others. Nothing here ever deletes a record on this device.
 *
 * A snapshot is a short list of `part` files that together hold every record (see `parts.ts`). It is sent
 * last, so a list never exists before its parts do. A list may point to a part that another device wrote.
 * Only its writer deletes a part, and only a while after the last list stopped pointing to it. Should that
 * still go wrong, nothing is lost: a library only grows, so the writer's own list covers what was in it.
 */

export interface RecordsOptions {
  db: Database;
  drive: Drive;
  now: () => number;
  /** How long this device's files must be missing before they are sent again. */
  missingGrace: number;
  /** Replace the change files with a snapshot once there are this many. */
  compactAfter: number;
  /** How long nothing must have pointed to a part before it is deleted. */
  partGrace: number;
  /** 1, or less in tests for smaller parts. */
  partScale: number;
  save: (state: State) => Promise<void>;
}

export interface PullResult {
  applied: number;
  conflicts: number;
  /** Files that could not be read. They are left alone and tried again next time. */
  unreadable: number;
  /** Something in Drive needs a newer version of the app. It is kept for after the update. */
  needsUpdate: boolean;
  /** Check again soon: a file changed while we were reading, or our own have just gone missing. */
  again: boolean;
}

const KIND = 'uninote';
const MONTH = 30 * 24 * 3600_000;
const HISTORY = 100;
/** Characters of changes in one log file, before compression. */
const LOG = 1024 * 1024;
/** Changes read from the local log, or merged, at a time. */
const PAGE = 100;
/** Bytes of log files that make a new snapshot worthwhile: as much as a snapshot is likely to send again. */
const COMPACT = { least: 256 * 1024, most: 2 * 1024 * 1024 };
/** From this much, see whether the contents are here already before downloading them. */
const LOOK = 256 * 1024;

const props = (f: DriveFile) => f.appProperties ?? {};
const isRecords = (f: DriveFile) => props(f)[KIND] === 'records';
const isPart = (f: DriveFile) => props(f)[KIND] === 'part';
const isErased = (f: DriveFile) => props(f)[KIND] === 'erased';
const oldestFirst = (a: DriveFile, b: DriveFile) => ((a.createdTime ?? '') < (b.createdTime ?? '') ? -1 : (a.createdTime ?? '') > (b.createdTime ?? '') ? 1 : a.id < b.id ? -1 : 1);

/** The latest stamp made by `deviceId` in some changes. */
function lastOwn(changes: readonly Change[], deviceId: string): Hlc | null {
  let last: Hlc | null = null;
  for (const { at } of changes) if (parseHlc(at).deviceId === deviceId && (!last || at > last)) last = at;
  return last;
}

export class Records {
  private readonly o: RecordsOptions;
  /** What Drive showed at the last look. New files can be missing from it for a while. */
  private listing: DriveFile[] = [];
  constructor(options: RecordsOptions) {
    this.o = options;
  }

  /** Take in what other devices have written. */
  async pull(state: State): Promise<PullResult> {
    const { db, drive, now } = this.o;
    const result: PullResult = { applied: 0, conflicts: 0, unreadable: 0, needsUpdate: false, again: false };
    if (db.schema > state.schema) {
      // An app update may know tables that were skipped before, so read everything once more.
      state.seen = {};
      for (const hash of state.partly) delete state.have[hash];
      state.partly = [];
      state.schema = db.schema;
    }
    const listing = (this.listing = await drive.list('appDataFolder'));
    await this.checkErased(state, listing);
    const files = listing.filter(isRecords).sort(oldestFirst);

    const known = new Set([...state.history.map((h) => h.id), ...state.own.map((f) => f.id), ...state.discard, ...(state.outbox ? [state.outbox.id] : [])]);
    const copies = files.filter((f) => props(f).writer === db.deviceId && !known.has(f.id));
    if (copies.length) await this.partFromCopy(state, copies, known);

    await this.checkMissing(state, files, result);

    const listed = new Set(files.map((f) => f.id));
    const at = now();
    for (const id of Object.keys(state.seen)) {
      if (listed.has(id)) state.seen[id] = at;
      else if (at - state.seen[id]! > MONTH) delete state.seen[id];
    }
    for (const hash of listing.filter(isPart).map((f) => props(f).hash!)) if (state.have[hash] !== undefined) state.have[hash] = at;
    for (const [hash, last] of Object.entries(state.have)) if (at - last > MONTH) delete state.have[hash];
    for (const id of [...Object.keys(state.refs), ...Object.keys(state.gaps)]) {
      if (listed.has(id)) continue;
      delete state.refs[id];
      delete state.gaps[id];
    }

    const changes: Change[] = [];
    const merged: string[] = [];
    for (const file of files) {
      if (props(file).writer === db.deviceId || known.has(file.id) || state.seen[file.id] !== undefined) continue;
      if (Number(props(file).format ?? 1) > FORMAT) {
        result.needsUpdate = true;
        continue;
      }
      let contents: RecordFile;
      try {
        contents = await unpack(await drive.download(file.id, Number(file.size ?? 0)));
      } catch (error) {
        if (error instanceof SyncError) throw error;
        // Replaced by a snapshot since we listed it: the next listing has that instead.
        if (!(error instanceof UnreadableFileError) && !(await drive.get(file.id))) result.again = true;
        else result.unreadable++;
        continue;
      }
      if (contents.schema > db.schema) result.needsUpdate ||= unknownIn(contents);
      if (contents.kind === 'snapshot') {
        state.refs[file.id] = contents.parts.map((p) => p.id);
        if (await this.takeParts(state, file, contents, result)) state.seen[file.id] = at;
        await this.o.save(state);
      } else {
        // Kept until the end and merged together, so that half-typed drafts do not become copies.
        changes.push(...contents.changes);
        merged.push(file.id);
      }
    }
    const lean = dropSupersededText(changes);
    for (let i = 0; i < lean.length; i += PAGE) {
      const done = await db.applyChanges(lean.slice(i, i + PAGE));
      result.applied += done.applied;
      result.conflicts += done.conflicts.length;
    }
    for (const id of merged) state.seen[id] = at;
    await this.o.save(state);
    return result;
  }

  /**
   * Merge the parts of another device's snapshot that are not here yet. Each one that is done is remembered,
   * so an interruption costs one part. Returns whether all of them are.
   */
  private async takeParts(state: State, file: DriveFile, manifest: Manifest, result: PullResult): Promise<boolean> {
    const { db, now, partScale } = this.o;
    let missing = manifest.parts.filter((p) => state.have[p.hash] === undefined);
    if (missing.reduce((sum, p) => sum + p.bytes, 0) >= LOOK * partScale) {
      // Their changes may have come one by one already. Then this library cuts into the same parts.
      const wanted = new Set(missing.map((p) => p.hash));
      for await (const { hash } of partsOf(db, partScale)) if (wanted.delete(hash)) state.have[hash] = now();
      missing = missing.filter((p) => state.have[p.hash] === undefined);
    }
    let whole = true;
    for (const part of missing) {
      if (state.have[part.hash] !== undefined) continue;
      const packed = await this.fetchPart(part);
      if (!packed) {
        whole = false;
        state.gaps[file.id] ??= now();
        // Usually this snapshot was replaced while we were reading, and the next listing shows the new one.
        if (now() - state.gaps[file.id]! < this.o.partGrace) result.again = true;
        else result.unreadable++;
        continue;
      }
      try {
        const done = await applyPart(db, packed, part.hash);
        result.applied += done.applied;
        result.conflicts += done.conflicts;
        if (done.unknown) state.partly.push(part.hash);
      } catch (error) {
        if (!(error instanceof UnreadableFileError)) throw error;
        whole = false;
        result.unreadable++;
        continue;
      }
      state.have[part.hash] = now();
      await this.o.save(state);
    }
    if (whole) delete state.gaps[file.id];
    return whole;
  }

  private async fetchPart(part: PartRef): Promise<Blob | null> {
    const twins = this.listing.filter((f) => isPart(f) && props(f).hash === part.hash && f.id !== part.id).map((f) => f.id);
    for (const id of [part.id, ...twins]) {
      try {
        return await this.o.drive.download(id, part.bytes);
      } catch (error) {
        if (error instanceof SyncError) throw error;
      }
    }
    return null;
  }

  /** Send what this device has changed. */
  async push(state: State): Promise<void> {
    const { drive } = this.o;
    for (;;) {
      if (!state.outbox) {
        const kind = state.snapshotDue || !state.own.some((f) => f.kind === 'snapshot') || this.crowded(state) ? 'snapshot' : 'log';
        const from = state.pushed;
        if (kind === 'snapshot') {
          const { to, ...snapshot } = await this.sendParts(state);
          state.outbox = { id: await drive.newId('appDataFolder'), nonce: newNonce(), kind, from, to, snapshot };
        } else {
          const to = (await this.changes(from)).at(-1)?.seq;
          if (to === undefined) break;
          state.outbox = { id: await drive.newId('appDataFolder'), nonce: newNonce(), kind, from, to };
        }
        // Saved before sending. If the answer is lost, the same id is used again and Drive says it exists.
        await this.o.save(state);
      }
      await this.send(state);
    }
    await this.tidy(state);
    await this.clearParts(state);
  }

  /** Changes after `from`, up to `to` or as many as fit in one file. */
  private async changes(from: number, to = Infinity): Promise<LoggedChange[]> {
    const all: LoggedChange[] = [];
    let size = 0;
    for (;;) {
      const page = await this.o.db.log.since(all.at(-1)?.seq ?? from, PAGE);
      for (const change of page) {
        if (change.seq > to) return all;
        size += JSON.stringify(change).length;
        // `to` was decided by this same rule, so a file that is sent again has the same changes in it.
        if (to === Infinity && all.length && size > LOG) return all;
        all.push(change);
      }
      if (page.length < PAGE) return all;
    }
  }

  /** Makes sure every part of a new snapshot is in Drive. Carries on where an earlier try stopped. */
  private async sendParts(state: State): Promise<{ to: number; last: Hlc | null; parts: PartRef[]; tables: string[] }> {
    const { db } = this.o;
    state.building = true;
    await this.o.save(state);
    // Everything up to here is in the records read after it. Later changes may be too, and go in the next log as well.
    const { seq: to } = await db.log.position();
    const parts: PartRef[] = [];
    const tables = new Set<string>();
    for await (const part of partsOf(db, this.o.partScale)) {
      parts.push(await this.sendPart(state, part));
      for (const table of part.tables) tables.add(table);
    }
    // Every stamp this device has made so far is at or below its clock, and so is every one in the parts.
    const { clock } = await db.log.position();
    const last = clock ? `${clock.slice(0, 15)}${db.deviceId}` : (state.history.at(-1)?.last ?? null);
    return { to, last, parts, tables: [...tables] };
  }

  private async sendPart(state: State, { hash, text }: Part): Promise<PartRef> {
    const { db, drive, now } = this.o;
    const listed = new Map(this.listing.filter(isPart).map((f) => [f.id, f]));
    const own = state.parts[hash];
    if (own?.sent && (listed.has(own.id) || (await drive.get(own.id)))) return { id: own.id, hash, bytes: own.bytes };

    // One that another device wrote will do, if its contents were checked here and a snapshot is holding on to it.
    if (state.have[hash] !== undefined) {
      const held = new Set([...Object.values(state.refs).flat(), ...(state.own.find((f) => f.parts)?.parts ?? []).map((p) => p.id)]);
      for (const file of listed.values()) {
        if (props(file).hash !== hash || props(file).writer === db.deviceId || !held.has(file.id)) continue;
        const there = await drive.get(file.id);
        if (there) return { id: file.id, hash, bytes: Number(there.size ?? 0) };
      }
    }

    const packed = await pack(text);
    for (;;) {
      const started = state.parts[hash];
      const part = { id: started && !started.sent ? started.id : await drive.newId('appDataFolder'), bytes: packed.size, sent: false };
      state.parts[hash] = part;
      // Saved first, so that after a lost answer the same id is used again.
      await this.o.save(state);
      const made = await drive.upload(
        {
          id: part.id, parents: ['appDataFolder'], name: `part-${db.deviceId}-${hash.slice(0, 12)}.json.gz`, mimeType: 'application/gzip',
          appProperties: { [KIND]: 'part', writer: db.deviceId, hash, format: String(FORMAT) },
        },
        packed,
      );
      if (props(made).hash !== hash) {
        // A copy of this device used the id for something else.
        delete state.parts[hash];
        continue;
      }
      part.sent = true;
      part.bytes = Number(made.size ?? packed.size);
      state.have[hash] = now();
      await this.o.save(state);
      return { id: part.id, hash, bytes: part.bytes };
    }
  }

  /** Delete parts of this device's that no snapshot has pointed to for a while. */
  private async clearParts(state: State): Promise<void> {
    const { db, drive, now } = this.o;
    const mine = state.own.find((f) => f.kind === 'snapshot');
    if (state.building || state.outbox || state.snapshotDue || state.discard.length || !mine?.parts) return;
    const used = new Set(mine.parts.map((p) => p.id));
    for (const file of this.listing) {
      if (!isRecords(file) || props(file).kind !== 'snapshot' || file.id === mine.id || state.history.some((h) => h.id === file.id)) continue;
      const refs = state.refs[file.id];
      // One we have not been able to read. It could point to anything.
      if (!refs) return;
      for (const id of refs) used.add(id);
    }
    const before = JSON.stringify([state.idle, Object.keys(state.parts)]);
    const there = new Set<string>();
    for (const file of this.listing) {
      if (!isPart(file) || props(file).writer !== db.deviceId) continue;
      there.add(file.id);
      if (used.has(file.id)) {
        delete state.idle[file.id];
        continue;
      }
      state.idle[file.id] ??= now();
      if (now() - state.idle[file.id]! < this.o.partGrace) continue;
      await drive.delete(file.id);
      delete state.idle[file.id];
      const hash = props(file).hash!;
      if (state.parts[hash]?.id === file.id) delete state.parts[hash];
    }
    for (const id of Object.keys(state.idle)) if (!there.has(id)) delete state.idle[id];
    for (const [hash, part] of Object.entries(state.parts)) if (!part.sent) delete state.parts[hash];
    if (JSON.stringify([state.idle, Object.keys(state.parts)]) !== before) await this.o.save(state);
  }

  /** Whether anything here is not in Drive yet. */
  async waiting(state: State): Promise<boolean> {
    return state.snapshotDue || !!state.outbox || (await this.o.db.log.since(state.pushed, 1)).length > 0;
  }

  private crowded(state: State): boolean {
    const logs = state.own.filter((f) => f.kind === 'log');
    const bytes = logs.reduce((sum, f) => sum + f.bytes, 0);
    const snapshot = state.own.find((f) => f.kind === 'snapshot')?.bytes ?? 0;
    // Making a snapshot reads the whole library, so a large one waits for a few more files.
    const patience = Math.min(5, Math.max(1, snapshot / (10 * 1024 * 1024)));
    return logs.length >= this.o.compactAfter * patience || bytes > Math.min(COMPACT.most, Math.max(COMPACT.least, snapshot));
  }

  private async send(state: State): Promise<void> {
    const { db, drive } = this.o;
    const { id, nonce, kind, from, to, snapshot } = state.outbox!;
    const header = { format: FORMAT, writer: db.deviceId, schema: db.schema, history: state.history.slice(-HISTORY) };
    const before = state.history.at(-1)?.last ?? null;
    let contents: RecordFile;
    if (kind === 'log') {
      const changes = await this.changes(from, to);
      contents = { ...header, kind, to, last: lastOwn(changes, db.deviceId) ?? before, changes: changes.map(({ seq: _, ...change }) => change) };
    } else {
      contents = { ...header, kind, to, ...snapshot! };
    }
    const text = JSON.stringify(contents);
    const body = await pack(text);
    const sum = (await hashBlob(new Blob([text]))).slice(0, 32);
    const made = await drive.upload(
      {
        id, parents: ['appDataFolder'], name: `${kind}-${db.deviceId}-${to}.json.gz`, mimeType: 'application/gzip',
        appProperties: { [KIND]: 'records', kind, writer: db.deviceId, nonce, sum, format: String(FORMAT) },
      },
      body,
    );
    if (props(made).nonce !== nonce || props(made).sum !== sum) {
      // The id was used already, for other contents. Perhaps by a copy of this device that was made
      // halfway through an upload. Never count what we have as sent: the next sync sorts it out.
      state.outbox = null;
      await this.o.save(state);
      throw new SyncError('busy', 'Another copy of this device is syncing');
    }
    const file: OwnFile = { id, kind, to, bytes: Number(made.size ?? body.size) };
    if (kind === 'snapshot') {
      file.parts = snapshot!.parts;
      file.bytes += file.parts.reduce((sum, p) => sum + p.bytes, 0);
      state.discard.push(...state.own.map((f) => f.id));
      state.own = [file];
      state.snapshotDue = false;
      state.building = false;
      for (const old of state.reread) delete state.seen[old];
      for (const hash of state.rereadParts) delete state.have[hash];
      state.reread = [];
      state.rereadParts = [];
    } else {
      state.own.push(file);
    }
    state.history = [...state.history, { id, last: contents.last }].slice(-HISTORY);
    state.pushed = Math.max(state.pushed, to);
    state.outbox = null;
    await this.o.save(state);
  }

  /** Remove files that a snapshot has replaced, once Drive confirms it has the snapshot. */
  private async tidy(state: State): Promise<void> {
    if (!state.discard.length) return;
    const snapshot = state.own.find((f) => f.kind === 'snapshot');
    if (!snapshot || !(await this.o.drive.get(snapshot.id))) return;
    await this.o.db.log.trim(snapshot.to);
    while (state.discard.length) {
      await this.o.drive.delete(state.discard[0]!);
      state.discard.shift();
      await this.o.save(state);
    }
  }

  /**
   * Files in Drive say they are from this device, but it never wrote them. So this library is a copy:
   * a restored backup, or a cloned computer. Become a new device, starting where the two parted.
   */
  private async partFromCopy(state: State, copies: DriveFile[], known: ReadonlySet<string>): Promise<void> {
    const { db, drive, now } = this.o;
    const shared = new Set<string>();
    for (const file of copies) {
      try {
        for (const { id } of (await unpack(await drive.download(file.id, Number(file.size ?? 0)))).history) shared.add(id);
      } catch (error) {
        if (error instanceof SyncError) throw error;
      }
    }
    // The other copy's list also holds files from after the split. Only what both know was written before it.
    const common = state.history.filter((h) => shared.has(h.id)).at(-1);
    await db.log.changeDevice(common?.last ?? null);
    const seen = { ...state.seen };
    // Reading our own earlier files back now would undo the new stamps before anyone else has them.
    const reread = [...known].filter((id) => seen[id] === undefined);
    for (const id of reread) seen[id] = now();
    const rereadParts = [...new Set([...state.rereadParts, ...Object.keys(state.parts), ...state.own.flatMap((f) => f.parts ?? []).map((p) => p.hash)])];
    const { have, partly, refs, schema, erased, lastSyncedAt } = state;
    Object.assign(state, freshState(state.account), { seen, reread: [...new Set([...state.reread, ...reread])], rereadParts, have, partly, refs, schema, erased, lastSyncedAt });
    await this.o.save(state);
  }

  /** Our files can vanish when someone clears the app's hidden data in Drive. Then everything is sent again. */
  private async checkMissing(state: State, files: DriveFile[], result: PullResult): Promise<void> {
    const listed = new Set(files.map((f) => f.id));
    for (const part of this.listing.filter(isPart)) listed.add(part.id);
    const missing = new Set<string>();
    // A snapshot of ours may also point to another device's part.
    for (const id of new Set(state.own.flatMap((f) => [f.id, ...(f.parts ?? []).map((p) => p.id)]))) {
      if (!listed.has(id) && !(await this.o.drive.get(id))) missing.add(id);
    }
    if (!missing.size) {
      state.missingSince = null;
      return;
    }
    state.missingSince ??= this.o.now();
    // Wait a little first. If they were erased on purpose from another device, the note saying so may not show yet.
    if (this.o.now() - state.missingSince < this.o.missingGrace) {
      result.again = true;
      return;
    }
    Object.assign(state, {
      own: state.own.filter((f) => !missing.has(f.id)), outbox: null, snapshotDue: true, missingSince: null,
      parts: Object.fromEntries(Object.entries(state.parts).filter(([, p]) => !missing.has(p.id))),
    });
  }

  private async checkErased(state: State, listing: DriveFile[]): Promise<void> {
    const marker = listing.filter(isErased).sort(oldestFirst).at(-1);
    if (!marker || marker.id === state.erased) return;
    const synced = state.own.length > 0 || state.lastSyncedAt !== null || !!state.outbox;
    if (synced) {
      const ours = this.oursIn(state);
      state.blockedBy = marker.id;
      await this.o.save(state);
      // Anything we sent while the other device was erasing goes too, because that was the wish.
      for (const id of ours) await this.o.drive.delete(id);
      throw new SyncError('erased', 'Everything was deleted from Drive on another device');
    }
    state.erased = marker.id;
  }

  private oursIn(state: State): string[] {
    return [...state.own.map((f) => f.id), ...state.discard, ...(state.outbox ? [state.outbox.id] : []), ...Object.values(state.parts).map((p) => p.id)];
  }

  /** Delete every hidden file, and leave a note so that other devices do not put them back. */
  async eraseAll(state: State): Promise<void> {
    const { drive } = this.o;
    const id = await drive.newId('appDataFolder');
    await drive.upload(
      { id, parents: ['appDataFolder'], name: 'erased.json', mimeType: 'application/json', appProperties: { [KIND]: 'erased' } },
      new Blob(['{}']),
    );
    for (const file of new Set([...this.oursIn(state), ...(await drive.list('appDataFolder')).map((f) => f.id)])) if (file !== id) await drive.delete(file);
    Object.assign(state, freshState(state.account), { blockedBy: id });
    await this.o.save(state);
  }
}

function unknownIn(file: RecordFile): boolean {
  const names = file.kind === 'log' ? file.changes.map((c) => c.table as string) : file.tables;
  return names.some((n) => !isTableName(n));
}
