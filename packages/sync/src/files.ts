import { type Database, type FileRecord, type FileStore, type Hlc, parseHlc, type Reader } from '@uninote/core';
import { type Drive, type DriveFile, FOLDER, statusOf } from './drive';
import { SyncError } from './errors';

/**
 * File contents, in a folder the student can see: `UniNote/<Paper>/Week N/`.
 *
 * A file is matched by the SHA-256 of its contents, kept in its Drive properties, so it is found
 * whatever it is called and wherever it was moved. The app only renames or moves a file when its place
 * in the app changes, so tidying up by hand in Drive is left alone.
 */

export interface FilesOptions {
  db: Database;
  drive: Drive;
  files: FileStore;
  now: () => number;
  /** How long after a file is deleted here before its Drive copy goes to the bin, leaving time for undo. */
  binAfter: number;
  onProgress: (done: number, total: number) => void;
}

export interface Place {
  paperId: string | null;
  /** Null for files that are not tied to a week. */
  week: number | null;
  name: string;
}

export interface Wanted {
  place: Map<string, Place>;
  /** Files deleted in the app long enough ago. */
  gone: Set<string>;
  /** Something is waiting for its undo time to pass. */
  later: boolean;
}

export interface FilesResult {
  /** Files that could not be sent or fetched, apart from network trouble. */
  failed: number;
  /** Files whose contents are neither here nor in Drive. Another device still has to send them. */
  elsewhere: number;
  later: boolean;
  /** Bytes UniNote uses in the visible folder. */
  bytes: number;
}

const UNREFERENCED_FOR = 10 * 60_000;

/** A name that works in Drive and in any folder it is copied to. */
export function safeName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const clean = name.replace(/[\u0000-\u001f\u007f]/g, '').replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim().replace(/^\.+|\.+$/g, '');
  return clean.slice(0, 120).trim() || 'Untitled';
}

function fileName(title: string, original: string): string {
  const ending = /\.[A-Za-z0-9]{1,8}$/.exec(original)?.[0] ?? '';
  const base = safeName(title || original);
  return ending && !base.toLowerCase().endsWith(ending.toLowerCase()) ? base + ending : base;
}

const deletedAt = (stamp: Hlc | null) => (stamp ? parseHlc(stamp).ms : 0);
const byAge = (a: { createdAt: number; id: string }, b: { createdAt: number; id: string }) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1);

/** Where every file belongs. Depends only on the records, so every device works out the same answer. */
export async function wantedFiles(db: Reader, now: number, binAfter: number): Promise<Wanted> {
  const [files, items, recordings, papers] = await Promise.all([
    db.files.list({ deleted: 'include' }), db.items.list({ deleted: 'include' }), db.recordings.list({ deleted: 'include' }), db.papers.list(),
  ]);
  const open = new Set(papers.map((p) => p.id));
  interface Use { paperId: string; week: number | null; title: string; createdAt: number; id: string; deletedAt: Hlc | null }
  const uses = new Map<string, Use[]>();
  const use = (hash: string | null, by: Use) => hash && uses.set(hash, [...(uses.get(hash) ?? []), by]);
  for (const item of items) use(item.fileId, item);
  for (const recording of recordings) {
    // The item for a recording knows its week. The recording knows the paper even without one.
    const item = items.find((i) => i.recordingId === recording.id && !i.deletedAt);
    use(recording.fileId, { ...recording, week: item?.week ?? null });
  }

  // A picture can be in a note as well as being a file of its own. Read only when something might go to the bin.
  let notes: ReturnType<typeof db.notes.list> | undefined;
  const inNote = async (hash: string) => (await (notes ??= db.notes.list())).filter((n) => n.body.includes(hash)).sort(byAge)[0];
  // Or on a handwritten page. Deleted pages and notebooks count, since they can come back. The index finds the
  // few pieces of ink that hold this picture without reading the rest.
  const inInk = async (hash: string): Promise<{ paperId: string | null } | undefined> => {
    const ink = (await db.inkChunks.list({ where: { files: hash }, deleted: 'include' })).sort(byAge)[0];
    if (!ink) return undefined;
    const page = await db.inkPages.get(ink.pageId, { deleted: 'include' });
    const notebook = page && (await db.notebooks.get(page.notebookId, { deleted: 'include' }));
    return { paperId: notebook?.paperId ?? null };
  };

  const wanted: Wanted = { place: new Map(), gone: new Set(), later: false };
  for (const file of files) {
    const all = uses.get(file.id) ?? [];
    const live = all.filter((u) => !u.deletedAt && open.has(u.paperId)).sort(byAge)[0];
    if (live) {
      wanted.place.set(file.id, { paperId: live.paperId, week: live.week, name: fileName(live.title, file.name) });
    } else if (file.deletedAt || (all.length && all.every((u) => u.deletedAt))) {
      const shown = (await inNote(file.id)) ?? (await inInk(file.id));
      if (shown) {
        wanted.place.set(file.id, { paperId: shown.paperId && open.has(shown.paperId) ? shown.paperId : null, week: null, name: fileName('', file.name) });
        continue;
      }
      // Only when the deletes themselves are here. Records that are merely missing prove nothing.
      const since = Math.max(deletedAt(file.deletedAt), ...all.map((u) => deletedAt(u.deletedAt)));
      if (now - since >= binAfter) wanted.gone.add(file.id);
      else wanted.later = true;
    } else if (!all.length) {
      // Its item is probably being made right now. A picture on a handwritten page has none, and goes at once.
      if (now - file.createdAt >= UNREFERENCED_FOR || (await inInk(file.id))) wanted.place.set(file.id, { paperId: null, week: null, name: fileName('', file.name) });
      else wanted.later = true;
    }
  }

  // Two different files can share a title. Number the later ones, oldest first.
  const created = new Map(files.map((f) => [f.id, f]));
  const taken = new Set<string>();
  for (const [, place] of [...wanted.place].sort(([a], [b]) => byAge(created.get(a)!, created.get(b)!))) {
    const key = (name: string) => `${place.paperId}/${place.week}/${name.toLowerCase()}`;
    const [, base, ending] = /^(.*?)(\.[A-Za-z0-9]{1,8})?$/s.exec(place.name)!;
    for (let n = 2; taken.has(key(place.name)); n++) place.name = `${base} (${n})${ending ?? ''}`;
    taken.add(key(place.name));
  }
  return wanted;
}

const KIND = 'uninote';
const props = (f: DriveFile) => f.appProperties ?? {};
const steady = (a: DriveFile, b: DriveFile) => ((a.createdTime ?? '') < (b.createdTime ?? '') ? -1 : (a.createdTime ?? '') > (b.createdTime ?? '') ? 1 : a.id < b.id ? -1 : 1);

/** Short and fixed length, because Drive limits each property to 124 bytes. */
async function mark(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest).slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
}

export class VisibleFiles {
  private readonly o: FilesOptions;
  private folders = new Map<string, DriveFile>();

  constructor(options: FilesOptions) {
    this.o = options;
  }

  async sync(wanted: Wanted, { keepOffline, mayBin }: { keepOffline: boolean; mayBin: boolean }): Promise<FilesResult> {
    const { db, drive, files } = this.o;
    const result: FilesResult = { failed: 0, elsewhere: 0, later: wanted.later, bytes: 0 };
    let listing = (await drive.list('drive')).filter((f) => props(f)[KIND]);
    if (await this.restoreFolders(listing, wanted)) listing = (await drive.list('drive')).filter((f) => props(f)[KIND]);
    await this.joinFolders(listing);

    const copies = new Map<string, DriveFile[]>();
    for (const f of listing.sort(steady)) {
      const hash = props(f).hash;
      if (props(f)[KIND] === 'file' && hash) copies.set(hash, [...(copies.get(hash) ?? []), f]);
    }
    const names = new Map((await db.papers.list()).map((p) => [p.id, safeName(p.name)]));

    let done = 0;
    const attempt = async (work: () => Promise<void>) => {
      try {
        await work();
      } catch (error) {
        // Trouble that would hit every file stops here. One odd file must not hold up the rest.
        if (error instanceof SyncError) throw error;
        result.failed++;
      }
      this.o.onProgress(++done, wanted.place.size);
    };

    for (const [hash, place] of wanted.place) {
      await attempt(async () => {
        const record = await db.files.get(hash, { deleted: 'include' });
        if (!record) return;
        let found = copies.get(hash) ?? [];
        // A new upload may not be listed yet. Asking for it directly always works.
        if (!found.length && record.driveId) {
          const known = await drive.get(record.driveId);
          if (known && props(known).hash === hash) found = [known];
        }
        // One in use beats one in the bin, then the oldest, so every device picks the same one.
        let copy = found.find((f) => !f.trashed) ?? found[0];
        const parent = await this.folderFor(place, names);
        const placed = await mark(`${parent.id}/${place.name}`);
        if (!copy) {
          const blob = await files.read(record);
          if (!blob) {
            result.elsewhere++;
            return;
          }
          copy = await this.send(record, blob, place.name, parent.id, placed);
        } else {
          if (copy.trashed || props(copy).placed !== placed) {
            const from = (copy.parents ?? []).filter((p) => p !== parent.id);
            const move = copy.parents?.includes(parent.id) ? undefined : { to: parent.id, from };
            const patch = { name: place.name, appProperties: { placed }, ...(copy.trashed ? { trashed: false } : {}) };
            copy = await drive.update(copy.id, patch, move);
          }
        }
        // Two devices can send the same file at the same moment. Everyone keeps the oldest, so the same
        // one is safe from all of them. Look first, because the listing may be out of date.
        for (const extra of found) {
          if (extra.id === copy.id || extra.trashed || extra.sha256Checksum !== hash || copy.sha256Checksum !== hash) continue;
          const kept = await drive.get(copy.id);
          if (kept && !kept.trashed) await drive.update(extra.id, { trashed: true });
        }
        if (record.driveId !== copy.id) await db.files.update(hash, { driveId: copy.id });
        result.bytes += Number(copy.size ?? record.size);
        if (keepOffline && !(await files.has(hash))) await this.fetch(hash, copy);
      });
    }

    if (mayBin) {
      for (const hash of wanted.gone) {
        for (const f of copies.get(hash) ?? []) if (!f.trashed) await drive.update(f.id, { trashed: true });
      }
    }
    return result;
  }

  /** Get the contents of a file that is only in Drive, and keep them here. */
  async fetch(hash: string, copy?: DriveFile): Promise<Blob> {
    const { db, drive, files } = this.o;
    const record = await db.files.get(hash, { deleted: 'include' });
    const here = record && (await files.read(record));
    if (here) return here;
    let from = copy ?? (record?.driveId ? await drive.get(record.driveId) : undefined);
    if (!from || props(from).hash !== hash) from = (await drive.list('drive')).filter((f) => props(f).hash === hash).sort(steady)[0];
    if (!from) throw new SyncError('other', 'This file is not in Drive yet. Open UniNote on the device it was added on.');
    const blob = await drive.download(from.id, Number(from.size ?? 0));
    await files.receive(hash, blob);
    return blob;
  }

  private async send(record: FileRecord, blob: Blob, name: string, parent: string, placed: string): Promise<DriveFile> {
    const { db, drive } = this.o;
    const key = `upload:${record.id}`;
    // Remembered, so that closing the app halfway through a large file does not start it again.
    const saved = await db.local.get<{ id: string; session?: string }>('sync', key);
    const id = saved?.id ?? (await drive.newId('drive'));
    if (!saved) await db.local.set('sync', key, { id });
    const made = await drive.upload(
      {
        id, name, parents: [parent], mimeType: record.mime,
        appProperties: { [KIND]: 'file', hash: record.id, placed, by: db.deviceId },
      },
      blob,
      { session: saved?.session, onSession: (session) => db.local.set('sync', key, { id, session }) },
    );
    await db.local.remove('sync', key);
    if (made.sha256Checksum && made.sha256Checksum !== record.id) {
      await drive.update(made.id, { trashed: true });
      throw new Error('Drive received different contents');
    }
    return made;
  }

  private async folderFor({ paperId, week }: Place, names: Map<string, string>): Promise<DriveFile> {
    const root = await this.folder('root', 'UniNote', 'root');
    if (!paperId) return this.folder('other', 'Other files', root.id);
    const paper = await this.folder(`paper:${paperId}`, names.get(paperId) ?? 'Untitled', root.id);
    return week === null ? paper : this.folder(`week:${paperId}:${week}`, `Week ${week}`, paper.id);
  }

  private async folder(key: string, name: string, parent: string): Promise<DriveFile> {
    const { drive } = this.o;
    const placed = await mark(name);
    let folder = this.folders.get(key);
    if (!folder) {
      // One just made may not be listed yet, so look at what this device remembers before making another.
      const id = await this.o.db.local.get<string>('sync', `folder:${key}`);
      const known = id ? await drive.get(id) : undefined;
      if (known && !known.trashed) folder = known;
    }
    if (!folder) {
      const id = await drive.newId('drive');
      folder = await drive.createFolder({ id, name, parents: [parent], appProperties: { [KIND]: 'folder', key, placed, by: this.o.db.deviceId } });
    } else if (props(folder).placed !== placed) {
      folder = await drive.update(folder.id, { name, appProperties: { placed } });
    }
    if (this.folders.get(key)?.id !== folder.id) await this.o.db.local.set('sync', `folder:${key}`, folder.id);
    this.folders.set(key, folder);
    return folder;
  }

  /** Someone put a folder in the bin by hand, but the app still has files in it. Take it out again. */
  private async restoreFolders(listing: DriveFile[], wanted: Wanted): Promise<boolean> {
    const needed = new Set<string>();
    for (const { paperId, week } of wanted.place.values()) {
      needed.add('root').add(paperId ? `paper:${paperId}` : 'other');
      if (paperId && week !== null) needed.add(`week:${paperId}:${week}`);
    }
    const inUse = new Set(listing.filter((f) => f.mimeType === FOLDER && !f.trashed).map((f) => props(f).key));
    let changed = false;
    for (const f of listing.filter((x) => x.mimeType === FOLDER && x.explicitlyTrashed).sort(steady)) {
      const key = props(f).key ?? '';
      if (!needed.has(key) || inUse.has(key)) continue;
      await this.o.drive.update(f.id, { trashed: false });
      inUse.add(key);
      changed = true;
    }
    return changed;
  }

  /** Two devices can make the same folder at the same moment. Use the oldest and move things across. */
  private async joinFolders(listing: DriveFile[]): Promise<void> {
    const { drive } = this.o;
    this.folders = new Map();
    const extras: [extra: DriveFile, keep: DriveFile][] = [];
    for (const f of listing.filter((x) => x.mimeType === FOLDER && !x.trashed).sort(steady)) {
      const key = props(f).key;
      if (!key) continue;
      const keep = this.folders.get(key);
      if (keep) extras.push([f, keep]);
      else this.folders.set(key, f);
    }
    for (const [extra, keep] of extras) {
      const kept = await drive.get(keep.id);
      if (!kept || kept.trashed) continue;
      for (const child of listing.filter((f) => f.parents?.includes(extra.id) && !f.trashed)) {
        try {
          const moved = await drive.update(child.id, {}, { to: keep.id, from: [extra.id] });
          child.parents = moved.parents ?? [keep.id];
        } catch (error) {
          if (!statusOf(error)) throw error;
        }
      }
      await drive.update(extra.id, { trashed: true });
    }
  }

  /** Move the whole visible folder to the Drive bin, and any of our files kept elsewhere. */
  async binAll(): Promise<void> {
    const mine = (await this.o.drive.list('drive')).filter((f) => props(f)[KIND] && !f.trashed);
    const roots = mine.filter((f) => props(f).key === 'root');
    for (const f of roots) await this.o.drive.update(f.id, { trashed: true });
    for (const f of mine) {
      if (roots.includes(f)) continue;
      const now = await this.o.drive.get(f.id);
      if (now && !now.trashed) await this.o.drive.update(f.id, { trashed: true });
    }
    for (const [key] of await this.o.db.local.entries('sync')) if (/^(folder|upload):/.test(key)) await this.o.db.local.remove('sync', key);
  }
}
