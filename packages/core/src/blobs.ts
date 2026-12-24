import type { Database } from './db';
import type { FileRecord } from './schema';

/** SHA-256 of the contents, as 64 hex characters. Reads the whole file into memory. */
export async function hashBlob(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Somewhere to keep file contents, by hash. */
export interface BlobBackend {
  readonly kind: 'opfs' | 'indexeddb';
  get(hash: string): Promise<Blob | undefined>;
  has(hash: string): Promise<boolean>;
  put(hash: string, blob: Blob): Promise<void>;
  delete(hash: string): Promise<void>;
  list(): Promise<string[]>;
}

const HASH = /^[0-9a-f]{64}$/;

export function indexedDbBackend(db: Database): BlobBackend {
  // Kept as an ArrayBuffer: some Safari versions lose Blobs that are stored directly.
  type Row = { hash: string; bytes: ArrayBuffer };
  return {
    kind: 'indexeddb',
    async get(hash) {
      const row = (await db.idb.get('_blobs', hash)) as Row | undefined;
      return row && new Blob([row.bytes]);
    },
    has: async (hash) => (await db.idb.count('_blobs', hash)) > 0,
    async put(hash, blob) {
      const row: Row = { hash, bytes: await blob.arrayBuffer() };
      await db.idb.put('_blobs', row);
    },
    delete: (hash) => db.idb.delete('_blobs', hash),
    list: async () => (await db.idb.getAllKeys('_blobs')) as string[],
  };
}

/** Undefined when this browser cannot write to OPFS from a page (for example older iPhones). */
export async function opfsBackend(folder = 'files'): Promise<BlobBackend | undefined> {
  let dir: FileSystemDirectoryHandle;
  try {
    const root = await navigator.storage.getDirectory();
    dir = await root.getDirectoryHandle(folder, { create: true });
    // Having the API is not proof that it works, so write something and read it back.
    const probe = await dir.getFileHandle('.probe', { create: true });
    const writer = await probe.createWritable();
    await writer.write('ok');
    await writer.close();
    if ((await (await probe.getFile()).text()) !== 'ok') return undefined;
  } catch {
    return undefined;
  }
  const find = async (hash: string) => {
    try {
      return await (await dir.getFileHandle(hash)).getFile();
    } catch (error) {
      if ((error as Error).name === 'NotFoundError') return undefined;
      throw error;
    }
  };
  return {
    kind: 'opfs',
    get: find,
    has: async (hash) => (await find(hash)) !== undefined,
    async put(hash, blob) {
      const handle = await dir.getFileHandle(hash, { create: true });
      try {
        // Contents only appear when close() succeeds, so a crash cannot leave half a file under its hash.
        const writer = await handle.createWritable();
        await writer.write(blob);
        await writer.close();
      } catch (error) {
        await dir.removeEntry(hash).catch(() => undefined);
        throw error;
      }
      if ((await handle.getFile()).size !== blob.size) throw new Error('The file could not be saved in full.');
    },
    async delete(hash) {
      await dir.removeEntry(hash).catch((error: Error) => {
        if (error.name !== 'NotFoundError') throw error;
      });
    },
    async list() {
      const names: string[] = [];
      for await (const name of dir.keys()) if (HASH.test(name)) names.push(name);
      return names;
    },
  };
}

/** File contents by hash. New files go to the first backend; reads look in all of them. */
export class FileStore {
  /** Set by sync while signed in: gets the contents of a file that is only in Drive. */
  source: ((hash: string) => Promise<Blob>) | null = null;
  private readonly db: Database;
  private readonly backends: readonly BlobBackend[];

  constructor(db: Database, backends: readonly BlobBackend[]) {
    this.db = db;
    this.backends = backends;
  }

  get kind() {
    return this.backends[0]!.kind;
  }

  /**
   * Keep a file and return its record. Adding the same contents again returns the record that is
   * already there. Contents are saved before the record, so a record never points at nothing here.
   */
  async add(blob: Blob, name: string): Promise<{ file: FileRecord; alreadyHad: boolean }> {
    const hash = await this.save(blob);
    return this.db.write(async (tx) => {
      const existing = await tx.files.get(hash);
      if (existing) return { file: existing, alreadyHad: true };
      const file = await tx.files.create({ id: hash, name, size: blob.size, mime: blob.type || 'application/octet-stream' });
      return { file, alreadyHad: false };
    });
  }

  /** Contents of a file, or undefined if they are not on this device (yet to download, say). */
  async read(file: Pick<FileRecord, 'id' | 'mime'>): Promise<Blob | undefined> {
    for (const backend of this.backends) {
      const blob = await backend.get(file.id);
      if (blob) return blob.slice(0, blob.size, file.mime);
    }
    return undefined;
  }

  /**
   * Contents of a file someone wants to open, downloading them when they are only in Drive.
   * Undefined when they are not here and there is nowhere to get them. Throws when a download fails.
   */
  async open(file: Pick<FileRecord, 'id' | 'mime'>): Promise<Blob | undefined> {
    const here = await this.read(file);
    if (here || !this.source) return here;
    const blob = await this.source(file.id);
    return blob.slice(0, blob.size, file.mime);
  }

  async has(hash: string): Promise<boolean> {
    for (const backend of this.backends) if (await backend.has(hash)) return true;
    return false;
  }

  /** For sync: store downloaded contents for a record that already exists. Checks the hash. */
  async receive(hash: string, blob: Blob): Promise<void> {
    await this.save(blob, hash);
  }

  private async save(blob: Blob, expected?: string): Promise<string> {
    const hash = await hashBlob(blob);
    if (expected && hash !== expected) throw new Error('The downloaded file does not match its fingerprint.');
    if (await this.has(hash)) return hash;
    let failure: unknown;
    for (const backend of this.backends) {
      try {
        await backend.put(hash, blob);
        return hash;
      } catch (error) {
        failure = error;
      }
    }
    throw failure;
  }

  /**
   * Free space taken by files deleted before `deletedBefore` (epoch milliseconds). Contents with no
   * record at all are left alone, because sync may be about to deliver the record.
   */
  async clean(deletedBefore: number): Promise<number> {
    const gone = (await this.db.files.list({ deleted: 'only' })).filter(
      (f) => f.deletedAt && parseInt(f.deletedAt.slice(0, 9), 36) < deletedBefore,
    );
    let freed = 0;
    for (const file of gone) {
      if ((await this.db.items.list({ where: { fileId: file.id } })).length) continue;
      if ((await this.db.recordings.list({ where: { fileId: file.id } })).length) continue;
      if (!(await this.has(file.id))) continue;
      for (const backend of this.backends) await backend.delete(file.id);
      freed += file.size;
    }
    return freed;
  }
}

/** `folder` keeps each library's files apart when a device holds more than one. See libraries.ts. */
export async function openFileStore(db: Database, folder?: string): Promise<FileStore> {
  const opfs = typeof navigator === 'undefined' ? undefined : await opfsBackend(folder);
  const fallback = indexedDbBackend(db);
  return new FileStore(db, opfs ? [opfs, fallback] : [fallback]);
}
