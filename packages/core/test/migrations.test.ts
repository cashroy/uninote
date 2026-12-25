import { describe, expect, it, vi } from 'vitest';
import { type Migration, MIGRATIONS, NewerDatabaseError, newId, openDatabase, SCHEMA_VERSION } from '../src/index';
import './helpers';

const next: Migration = {
  version: SCHEMA_VERSION + 1,
  about: 'test: a new index, a new table and rewritten rows',
  async up(db, tx) {
    db.createObjectStore('extras', { keyPath: 'id' });
    const papers = tx.objectStore('papers');
    papers.createIndex('name', 'name');
    for (let cursor = await papers.openCursor(); cursor; cursor = await cursor.continue()) {
      await cursor.update({ ...cursor.value, name: cursor.value.name.toUpperCase() });
    }
  },
};

describe('migrations', () => {
  it('are numbered 1, 2, 3 with no gaps', () => {
    expect(MIGRATIONS.map((m) => m.version)).toEqual(MIGRATIONS.map((_, i) => i + 1));
  });

  it('upgrade an existing library without losing anything', async () => {
    const name = `test-${newId()}`;
    const old = await openDatabase({ name });
    const paper = await old.papers.create({ name: 'compx101' });
    await old.notes.create({ body: 'text' });
    old.close();
    const db = await openDatabase({ name, migrations: [...MIGRATIONS, next] });
    expect(db.schema).toBe(SCHEMA_VERSION + 1);
    expect(db.deviceId).toBe(old.deviceId);
    expect((await db.papers.get(paper.id))!.name).toBe('COMPX101');
    expect((await db.notes.list())[0]!.body).toBe('text');
    expect([...db.idb.objectStoreNames]).toContain('extras');
    expect(await db.log.since(0)).toHaveLength(2);
  });

  it('run in order on a new install', async () => {
    const db = await openDatabase({ name: `test-${newId()}`, migrations: [...MIGRATIONS, next] });
    expect([...db.idb.objectStoreNames]).toContain('extras');
  });

  it('refuse to open a library from a newer version', async () => {
    const name = `test-${newId()}`;
    (await openDatabase({ name, migrations: [...MIGRATIONS, next] })).close();
    await expect(openDatabase({ name })).rejects.toBeInstanceOf(NewerDatabaseError);
  });

  it('leave the library as it was if one fails', async () => {
    const name = `test-${newId()}`;
    const old = await openDatabase({ name });
    await old.papers.create({ name: 'safe' });
    old.close();
    const broken: Migration = { version: SCHEMA_VERSION + 1, about: 'broken', up: () => Promise.reject(new Error('broken')) };
    await expect(openDatabase({ name, migrations: [...MIGRATIONS, broken] })).rejects.toThrow('broken');
    const db = await openDatabase({ name });
    expect((await db.papers.list())[0]!.name).toBe('safe');
  });

  it('close an old tab and tell it, instead of blocking the upgrade', async () => {
    const name = `test-${newId()}`;
    const onOutdated = vi.fn();
    await openDatabase({ name, onOutdated });
    const db = await openDatabase({ name, migrations: [...MIGRATIONS, next] });
    expect(onOutdated).toHaveBeenCalledOnce();
    expect(db.schema).toBe(SCHEMA_VERSION + 1);
  });
});

describe('version 3', () => {
  it('adds links and devices to a library made before them, and keeps what was there', async () => {
    const name = `test-${newId()}`;
    const before = MIGRATIONS.slice(0, 2).map((m): Migration => (m.version === 1 ? {
      ...m,
      up(db, tx) {
        m.up(db, tx);
        for (const table of ['shares', 'devices']) db.deleteObjectStore(table);
      },
    } : m));
    const old = await openDatabase({ name, migrations: before });
    expect([...old.idb.objectStoreNames]).not.toContain('shares');
    // The tables are not there yet, so this goes in as an older version would have written it.
    await old.idb.put('papers', { id: 'p', name: 'COMPX101', updatedAt: '', deviceId: 'd', deletedAt: null, createdAt: 1, _s: { name: '1', createdAt: '1' } });
    old.close();
    const db = await openDatabase({ name });
    expect(db.schema).toBe(3);
    expect((await db.papers.get('p'))!.name).toBe('COMPX101');
    const share = await db.shares.create({ kind: 'note', title: 'Heaps', sourceId: 'i', code: 'c', key: 'k', expiresAt: 5 });
    expect(share.endedAt).toBeNull();
    await db.devices.put(db.deviceId, { seenAt: 7 });
    expect((await db.devices.list())[0]).toMatchObject({ id: db.deviceId, seenAt: 7 });
  });
});

describe('version 2', () => {
  it('adds the handwriting tables to a library made before them', async () => {
    const name = `test-${newId()}`;
    const first: Migration = {
      ...MIGRATIONS[0]!,
      up(db, tx) {
        MIGRATIONS[0]!.up(db, tx);
        for (const table of ['notebooks', 'inkPages', 'inkChunks']) db.deleteObjectStore(table);
      },
    };
    (await openDatabase({ name, migrations: [first] })).close();
    const db = await openDatabase({ name });
    await db.inkChunks.create({ pageId: 'page', startedAt: 1, p0: 'AQ==', files: ['one', 'two'] });
    expect((await db.inkChunks.list({ where: { pageId: 'page' } }))[0]).toMatchObject({ p0: 'AQ==' });
    // Found by any picture it holds, without reading the rest of the ink.
    for (const files of ['one', 'two']) expect(await db.inkChunks.list({ where: { files } })).toHaveLength(1);
    expect(await db.inkChunks.list({ where: { files: 'three' } })).toEqual([]);
    expect(await db.notebooks.list({ where: { paperId: 'none' } })).toEqual([]);
  });
});
