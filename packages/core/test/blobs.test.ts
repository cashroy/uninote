import { describe, expect, it } from 'vitest';
import { type BlobBackend, FileStore, hashBlob, indexedDbBackend, openFileStore } from '../src/index';
import { device, fakeTime } from './helpers';

const pdf = (text: string) => new Blob([text], { type: 'application/pdf' });

function memory(options: { full?: boolean } = {}) {
  const map = new Map<string, Blob>();
  const backend: BlobBackend = {
    kind: 'opfs',
    get: async (h) => map.get(h),
    has: async (h) => map.has(h),
    put: async (h, b) => {
      if (options.full) throw new DOMException('full', 'QuotaExceededError');
      map.set(h, b);
    },
    delete: async (h) => void map.delete(h),
    list: async () => [...map.keys()],
  };
  return { backend, map };
}

describe('files', () => {
  it('hashes contents', async () => {
    expect(await hashBlob(new Blob(['abc']))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('hashes a large file in pieces to the same answer', async () => {
    const bytes = Uint8Array.from({ length: 200_003 }, (_, i) => (i * 7) ^ (i >> 5));
    const blob = new Blob([bytes]);
    const whole = await hashBlob(blob);
    for (const piece of [1, 63, 64, 65, 4096, 200_003, 1_000_000].filter((p) => p > 1)) expect(await hashBlob(blob, 0, piece)).toBe(whole);
    expect(await hashBlob(new Blob([]), -1)).toBe(await hashBlob(new Blob([])));
  });

  it('never reads a large file whole, in the database either', async () => {
    const db = await device();
    const backend = indexedDbBackend(db, 1000);
    const bytes = Uint8Array.from({ length: 4500 }, (_, i) => i % 251);
    const blob = new Blob([bytes]);
    blob.arrayBuffer = () => Promise.reject(new Error('read whole'));
    const hash = await hashBlob(blob, 1000, 1000);
    await backend.put(hash, blob);
    expect(await db.idb.count('_blobs')).toBe(6);
    expect(new Uint8Array(await (await backend.get(hash))!.arrayBuffer())).toEqual(bytes);
    expect(await backend.has(hash)).toBe(true);
    expect(await backend.list()).toEqual([hash]);
    await backend.delete(hash);
    expect(await db.idb.count('_blobs')).toBe(0);
  });

  it('leaves nothing behind when a large file is cut short', async () => {
    const db = await device();
    const backend = indexedDbBackend(db, 1000);
    const blob = new Blob([new Uint8Array(3000)]);
    const slice = blob.slice.bind(blob);
    blob.slice = (from, to) => (from === 2000 ? ({ arrayBuffer: () => Promise.reject(new Error('gone')) } as unknown as Blob) : slice(from, to));
    await expect(backend.put('a'.repeat(64), blob)).rejects.toThrow('gone');
    expect(await db.idb.count('_blobs')).toBe(0);
    expect(await backend.has('a'.repeat(64))).toBe(false);
  });

  it('keeps one copy and one record of the same contents, whatever the name', async () => {
    const db = await device();
    const files = await openFileStore(db);
    const first = await files.add(pdf('slides'), 'a.pdf');
    const again = await files.add(pdf('slides'), 'b.pdf');
    const other = await files.add(pdf('other'), 'a.pdf');
    expect(first.alreadyHad).toBe(false);
    expect(again).toEqual({ file: first.file, alreadyHad: true });
    expect(other.file.id).not.toBe(first.file.id);
    expect(await db.files.list()).toHaveLength(2);
    expect(await db.idb.count('_blobs')).toBe(2);
  });

  it('copes with the same file added twice at once', async () => {
    const db = await device();
    const files = await openFileStore(db);
    await Promise.all([files.add(pdf('x'), 'a'), files.add(pdf('x'), 'a')]);
    expect(await db.files.list()).toHaveLength(1);
  });

  it('gives back the same bytes and type', async () => {
    const files = await openFileStore(await device());
    const { file } = await files.add(pdf('slides'), 'a.pdf');
    const blob = (await files.read(file))!;
    expect(await blob.text()).toBe('slides');
    expect(blob.type).toBe('application/pdf');
    expect(await files.read({ id: 'f'.repeat(64), mime: '' })).toBeUndefined();
  });

  it('brings the record back when a deleted file is added again', async () => {
    const db = await device();
    const files = await openFileStore(db);
    const { file } = await files.add(pdf('x'), 'old.pdf');
    await db.files.remove(file.id);
    expect((await files.add(pdf('x'), 'new.pdf')).file).toMatchObject({ id: file.id, name: 'new.pdf', deletedAt: null });
  });

  it('falls back when the first store fails, and reads from either', async () => {
    const db = await device();
    const { backend, map } = memory({ full: true });
    const files = new FileStore(db, [backend, indexedDbBackend(db)]);
    const { file } = await files.add(pdf('x'), 'a.pdf');
    expect(map.size).toBe(0);
    expect(await (await files.read(file))!.text()).toBe('x');
  });

  it('writes no record when the contents could not be saved', async () => {
    const db = await device();
    const files = new FileStore(db, [memory({ full: true }).backend]);
    await expect(files.add(pdf('x'), 'a.pdf')).rejects.toThrow('full');
    expect(await db.files.list()).toEqual([]);
  });

  it('refuses a download that does not match its hash', async () => {
    const files = await openFileStore(await device());
    await expect(files.receive('0'.repeat(64), pdf('tampered'))).rejects.toThrow('fingerprint');
  });

  it('frees space only for files deleted long enough ago and not used', async () => {
    const time = fakeTime();
    const db = await device({ now: time.now });
    const { backend, map } = memory();
    const files = new FileStore(db, [backend]);
    const old = (await files.add(pdf('old'), 'old')).file;
    const used = (await files.add(pdf('used'), 'used')).file;
    await files.add(pdf('live'), 'live');
    await db.items.create({ paperId: 'p', type: 'file', title: 'x', fileId: used.id });
    await db.files.remove(old.id);
    await db.files.remove(used.id);
    expect(await files.clean(time.now() - 1)).toBe(0);
    time.forward(1000);
    expect(await files.clean(time.now())).toBe(3);
    expect(map.has(old.id)).toBe(false);
    expect(map.size).toBe(2);
  });

  it('opens a file from this device first, and downloads it only when it has to', async () => {
    const db = await device();
    const files = await openFileStore(db);
    const { file } = await files.add(pdf('here'), 'a.pdf');
    const elsewhere = { id: await hashBlob(pdf('elsewhere')), mime: 'application/pdf' };
    const asked: string[] = [];
    expect(await files.open(elsewhere)).toBeUndefined();
    files.source = async (hash) => {
      asked.push(hash);
      return pdf('elsewhere');
    };
    expect(await (await files.open(file))!.text()).toBe('here');
    expect(asked).toEqual([]);
    expect(await (await files.open(elsewhere))!.text()).toBe('elsewhere');
    expect(asked).toEqual([elsewhere.id]);
  });
});
