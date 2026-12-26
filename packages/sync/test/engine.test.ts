import { newId, openDatabase, openFileStore } from '@uninote/core';
import { describe, expect, it } from 'vitest';
import type { Fault } from '../src/fake/google';
import { linkAccount, mergeLibraries, setKeepOffline } from '../src/index';
import { clone, contents, device, ME, settle, world } from './helpers';

const titles = async (d: { db: Awaited<ReturnType<typeof device>>['db'] }) => (await d.db.notes.list()).map((n) => n.title).sort();
const hidden = (w: ReturnType<typeof world>, email = ME) => [...w.google.user(email).files.values()].filter((f) => f.space === 'appDataFolder');
/** Without the parts that snapshots are made of. */
const records = (w: ReturnType<typeof world>) => hidden(w).filter((f) => f.appProperties.uninote === 'records');

describe('records', () => {
  it('sends notes made before signing in, and joins them with what a second device had', async () => {
    const w = world();
    const laptop = await device(w);
    await laptop.db.notes.create({ title: 'From the laptop' });
    const phone = await device(w);
    await phone.db.notes.create({ title: 'From the phone' });
    expect((await laptop.sync()).status).toBe('idle');
    await phone.sync();
    await laptop.sync();
    for (const d of [laptop, phone]) expect(await titles(d)).toEqual(['From the laptop', 'From the phone']);
    expect(await laptop.engine.hasRemoteData()).toBe(true);
  });

  it('keeps both texts when two devices edit the same note', async () => {
    const w = world();
    const [a, b] = [await device(w), await device(w)];
    const note = await a.db.notes.create({ title: 'Shared', body: 'start' });
    await a.sync();
    await b.sync();
    await a.db.notes.update(note.id, { body: 'start, then A' });
    await b.db.notes.update(note.id, { body: 'start, then B' });
    await settle(w, [a, b], 3);
    expect(await contents(a.db)).toEqual(await contents(b.db));
    expect((await a.db.notes.list()).map((n) => n.body).sort()).toEqual(['start, then A', 'start, then B']);
  });

  it('never writes to a file that exists, and only ever adds files under its own name', async () => {
    const w = world();
    const [a, b] = [await device(w, { engine: { compactAfter: 3 } }), await device(w, { engine: { compactAfter: 3 } })];
    for (let i = 0; i < 12; i++) {
      await [a, b][i % 2]!.db.notes.create({ title: `n${i}` });
      await a.sync();
      await b.sync();
    }
    expect(w.google.requests.some((r) => r.method === 'PATCH' || r.method === 'PUT')).toBe(false);
    for (const f of hidden(w)) expect(f.name).toContain(f.appProperties.writer);
    // Older files are cleared away as snapshots replace them, and the local log with them.
    expect(hidden(w).length).toBeLessThanOrEqual(8);
    expect((await a.db.log.since(0)).length).toBeLessThan(6);
    await a.sync();
    const fresh = await device(w);
    await fresh.sync();
    expect(await contents(fresh.db)).toEqual(await contents(a.db));
  });

  it.each([1, 2])('carries on from a lost answer without sending twice, upload %i', async (which) => {
    let uploads = 0;
    const w = world();
    const d = await device(w);
    await d.db.notes.create({ title: 'One' });
    let arrived = false;
    // The upload works, then the network goes before anyone hears about it.
    w.google.fault = ({ path }): Fault | undefined => {
      if (arrived) return { kind: 'cut', when: 'before' };
      if (!path.startsWith('/upload') || ++uploads < which) return undefined;
      arrived = true;
      return { kind: 'cut', when: 'after' };
    };
    expect((await d.sync()).status).toBe('offline');
    expect(hidden(w)).toHaveLength(which);
    w.google.fault = undefined;
    await d.restart();
    expect((await d.sync()).status).toBe('idle');
    // One part, and the list that points to it.
    expect(hidden(w)).toHaveLength(2);
  });

  it('sends everything again when the hidden files were deleted by hand, but not at once', async () => {
    const w = world();
    const d = await device(w);
    await d.db.notes.create({ title: 'Keep me' });
    await d.sync();
    w.google.clearHidden(ME);
    await d.sync();
    expect(hidden(w)).toHaveLength(0);
    expect(await titles(d)).toEqual(['Keep me']);
    w.forward(60_000);
    await d.sync();
    expect(records(w)).toHaveLength(1);
    const other = await device(w);
    await other.sync();
    expect(await titles(other)).toEqual(['Keep me']);
  });

  it('gives a restored backup an id of its own, and keeps both sets of edits', async () => {
    const w = world();
    const laptop = await device(w);
    const note = await laptop.db.notes.create({ title: 'Essay', body: 'draft' });
    await laptop.sync();
    const backup = await clone(laptop.db);
    await laptop.db.notes.update(note.id, { body: 'draft, edited after the backup' });
    await laptop.sync();
    const restored = await device(w, { database: backup });
    const id = restored.db.deviceId;
    expect(id).toBe(laptop.db.deviceId);
    w.forward(1000);
    await restored.db.notes.update(note.id, { body: 'draft, edited on the restored one' });
    await settle(w, [restored, laptop], 4);
    expect(restored.db.deviceId).not.toBe(id);
    expect(await contents(restored.db)).toEqual(await contents(laptop.db));
    expect((await laptop.db.notes.list()).map((n) => n.body).sort()).toEqual(['draft, edited after the backup', 'draft, edited on the restored one']);
  });

  it('skips a damaged file and still merges the rest', async () => {
    const w = world();
    const [a, b, c] = [await device(w), await device(w), await device(w)];
    await a.db.notes.create({ title: 'Broken on the way' });
    await b.db.notes.create({ title: 'Fine' });
    await b.sync();
    await a.sync();
    const file = hidden(w).find((f) => f.appProperties.writer === a.db.deviceId)!;
    const good = file.bytes;
    file.bytes = good.slice(0, 40);
    const state = await c.sync();
    expect(state).toMatchObject({ status: 'idle', notes: { unreadable: 1 } });
    expect(await titles(c)).toEqual(['Fine']);
    file.bytes = good;
    await c.sync();
    expect(await titles(c)).toEqual(['Broken on the way', 'Fine']);
  });

  it('keeps what it does not know for after an update, and reads it again then', async () => {
    const w = world();
    const newer = await device(w);
    await newer.db.notes.create({ title: 'Known' });
    // As a later version of the app would: a table this one has never heard of.
    const { log } = newer.db;
    const [tables, page, read] = [log.tables(), log.page.bind(log), log.read.bind(log)];
    const sticker = { id: 'x', _s: {} } as never;
    log.tables = () => [...tables, 'stickers' as never];
    log.page = async (table, ...rest) => ((table as string) === 'stickers' ? [sticker] : page(table, ...rest));
    log.read = async (wanted) => Promise.all(wanted.map(async (one) => ((one.table as string) === 'stickers' ? sticker : (await read([one]))[0])));
    (newer.db as { schema: number }).schema++;
    await newer.sync();
    const older = await device(w);
    expect(await older.sync()).toMatchObject({ status: 'idle', notes: { needsUpdate: true } });
    expect(await titles(older)).toEqual(['Known']);
    const downloads = () => w.google.requests.filter((r) => r.path.includes('/files/1') && r.method === 'GET').length;
    const before = downloads();
    await older.sync();
    expect(downloads()).toBe(before);
    await older.restart();
    (older.db as { schema: number }).schema++;
    await older.sync();
    expect(downloads()).toBeGreaterThan(before);
  });
});

describe('trouble', () => {
  it('waits and tries again when Google asks it to slow down', async () => {
    const w = world();
    const d = await device(w);
    await d.db.notes.create({ title: 'One' });
    let left = 3;
    w.google.fault = () => (left-- > 0 ? { kind: 'error', status: 429, reason: 'rateLimitExceeded', retryAfter: 20 } : undefined);
    const before = w.now();
    expect((await d.sync()).status).toBe('idle');
    expect(w.now() - before).toBeGreaterThanOrEqual(60_000);
  });

  it('says Drive is full, keeps reading, and recovers when there is room', async () => {
    const w = world({ storage: 3000 });
    const [a, b] = [await device(w), await device(w)];
    await a.db.notes.create({ title: 'Small' });
    await a.sync();
    const big = Array.from({ length: 300 }, () => newId()).join(' ');
    await b.db.notes.create({ title: 'Too big', body: big });
    expect(await b.sync()).toMatchObject({ status: 'error', problem: 'full', waiting: true, passes: true });
    expect(await titles(b)).toEqual(['Small', 'Too big']);
    w.google.user(ME).storage = 1e9;
    expect((await b.sync()).status).toBe('idle');
    await a.sync();
    expect(await titles(a)).toEqual(['Small', 'Too big']);
  });

  it('is only waiting when offline, and sends the queue later', async () => {
    const w = world();
    const d = await device(w);
    d.online = false;
    await d.db.notes.create({ title: 'On the bus' });
    expect(await d.sync()).toMatchObject({ status: 'offline', waiting: true });
    d.online = true;
    expect(await d.sync()).toMatchObject({ status: 'idle', waiting: false });
  });

  it('stops when access is removed, and picks up after signing in again', async () => {
    const w = world();
    const d = await device(w);
    await d.sync();
    d.tokens.refused = true;
    w.google.revokeAll(ME);
    await d.db.notes.create({ title: 'Later' });
    expect(await d.sync()).toMatchObject({ status: 'error', problem: 'sign-in', passes: false, waiting: true });
    d.tokens.refused = false;
    expect(await d.sync()).toMatchObject({ status: 'idle', waiting: false });
  });

  it('says so when Drive permission is missing', async () => {
    const w = world();
    const d = await device(w);
    const real = w.google.tokenFor.bind(w.google);
    w.google.tokenFor = (email) => real(email, ['openid']);
    expect(await d.sync()).toMatchObject({ status: 'error', problem: 'permission', passes: false });
  });
});

describe('two people on one device', () => {
  it('never sends one person’s notes to another’s Drive', async () => {
    const w = world();
    const d = await device(w);
    await d.db.notes.create({ title: 'Alex’s diary' });
    d.tokens.email = 'sam@example.com';
    expect(await d.sync()).toMatchObject({ status: 'error', problem: 'account' });
    await expect(linkAccount(d.db, w.google.user('sam@example.com').id)).rejects.toMatchObject({ problem: 'account' });
    expect(w.google.user('sam@example.com').files.size).toBe(0);
    d.tokens.email = ME;
    await d.restart();
    expect((await d.sync()).status).toBe('idle');
  });

  it('will not sync a library that nobody has linked', async () => {
    const w = world();
    const d = await device(w, { link: false });
    expect(await d.sync()).toMatchObject({ status: 'error', problem: 'account' });
    expect(w.google.requests).toHaveLength(0);
  });

  it('adds notes made while signed out to the account’s own library, files too', async () => {
    const w = world();
    const mine = await device(w);
    await mine.db.notes.create({ title: 'Old' });
    await mine.sync();
    const loose = await openDatabase({ name: `loose-${newId()}` });
    const files = await openFileStore(loose);
    const paper = await loose.papers.create({ name: 'COMPX101' });
    const { file } = await files.add(new Blob(['slides']), 'slides.pdf');
    await loose.items.create({ paperId: paper.id, type: 'file', title: 'Slides', fileId: file.id });
    await loose.notes.create({ title: 'New' });
    await mergeLibraries({ db: loose, files }, { db: mine.db, files: mine.files });
    await mine.sync();
    const other = await device(w);
    await other.sync();
    expect(await titles(other)).toEqual(['New', 'Old']);
    expect(w.google.tree(ME)).toEqual(['UniNote/COMPX101/Slides.pdf']);
  });
});

describe('deleting everything from Drive', () => {
  it('empties Drive, keeps every device’s notes, and stays off until asked', async () => {
    const w = world();
    const [a, b] = [await device(w), await device(w)];
    const paper = await a.db.papers.create({ name: 'P' });
    const { file } = await a.files.add(new Blob(['x']), 'x.txt');
    await a.db.items.create({ paperId: paper.id, type: 'file', title: 'x', fileId: file.id });
    await settle(w, [a, b], 2);
    await a.engine.eraseDrive();
    expect(hidden(w).map((f) => f.name)).toEqual(['erased.json']);
    expect(w.google.tree(ME)).toEqual([]);
    await b.db.notes.create({ title: 'Still here' });
    expect(await b.sync()).toMatchObject({ status: 'error', problem: 'erased', passes: false });
    expect(await a.sync()).toMatchObject({ status: 'error', problem: 'erased' });
    w.forward(3600_000);
    await b.restart();
    await b.sync();
    expect(hidden(w)).toHaveLength(1);
    expect(await titles(b)).toEqual(['Still here']);

    await b.engine.resume();
    expect(b.engine.state.status).toBe('idle');
    expect(w.google.tree(ME)).toEqual(['UniNote/P/x.txt']);
    // A new device after an erase simply starts.
    const c = await device(w);
    expect((await c.sync()).status).toBe('idle');
    expect(await titles(c)).toEqual(['Still here']);
  });
});

describe('files', () => {
  async function withFile(w = world(), text = 'contents', name = 'lecture11.pdf', week: number | null = 6) {
    const d = await device(w);
    const paper = await d.db.papers.create({ name: 'COMPX101' });
    const { file } = await d.files.add(new Blob([text], { type: 'application/pdf' }), name);
    const item = await d.db.items.create({ paperId: paper.id, type: 'file', title: 'Lecture 11', fileId: file.id, week });
    return { w, d, paper, file, item };
  }

  it('puts files in readable folders, and follows renames and moves', async () => {
    const { w, d, paper, item } = await withFile();
    await d.sync();
    expect(w.google.tree(ME)).toEqual(['UniNote/COMPX101/Week 6/Lecture 11.pdf']);
    await d.db.items.update(item.id, { week: 7, title: 'Recursion: part 1/2' });
    await d.db.papers.update(paper.id, { name: 'COMPX102' });
    await d.sync();
    expect(w.google.tree(ME)).toEqual(['UniNote/COMPX102/Week 7/Recursion- part 1-2.pdf']);
    const uploads = w.google.requests.filter((r) => r.path.startsWith('/upload') && r.method === 'POST').length;
    await d.sync({ full: true });
    expect(w.google.requests.filter((r) => r.path.startsWith('/upload') && r.method === 'POST')).toHaveLength(uploads);
  });

  it('leaves alone what someone tidied by hand in Drive', async () => {
    const { w, d } = await withFile();
    await d.sync();
    const file = [...w.google.user(ME).files.values()].find((f) => f.name === 'Lecture 11.pdf')!;
    file.name = 'my own name.pdf';
    file.parent = 'root';
    await d.sync({ full: true });
    expect(w.google.tree(ME)).toEqual(['my own name.pdf']);
  });

  it('puts back a file or folder binned by hand while the app still has it', async () => {
    const { w, d } = await withFile();
    await d.sync();
    const all = () => [...w.google.user(ME).files.values()];
    all().find((f) => f.name === 'UniNote')!.binned = true;
    await d.sync({ full: true });
    expect(w.google.tree(ME)).toEqual(['UniNote/COMPX101/Week 6/Lecture 11.pdf']);
    const file = all().find((f) => f.name === 'Lecture 11.pdf')!;
    w.google.user(ME).files.delete(file.id);
    await d.sync({ full: true });
    expect(w.google.tree(ME)).toEqual(['UniNote/COMPX101/Week 6/Lecture 11.pdf']);
  });

  it('downloads a file only when it is opened, or all of them when asked', async () => {
    const { w, d, file } = await withFile();
    await d.sync();
    const [b, c] = [await device(w), await device(w)];
    await b.sync();
    expect(await b.files.has(file.id)).toBe(false);
    b.files.source = (hash) => b.engine.fetchFile(hash);
    expect(await b.files.read(file)).toBeUndefined();
    expect(await (await b.files.open(file))!.text()).toBe('contents');
    expect(await b.files.has(file.id)).toBe(true);
    await setKeepOffline(c.db, true);
    await c.sync();
    expect(await c.files.has(file.id)).toBe(true);
  });

  it('never accepts a download with the wrong contents', async () => {
    const { w, d, file } = await withFile();
    await d.sync();
    const b = await device(w);
    await b.sync();
    const stored = [...w.google.user(ME).files.values()].find((f) => f.appProperties.hash === file.id)!;
    stored.bytes = new TextEncoder().encode('tampered');
    await expect(b.engine.fetchFile(file.id)).rejects.toThrow(/fingerprint/);
    expect(await b.files.has(file.id)).toBe(false);
  });

  it('carries on with a large upload after the app is closed', async () => {
    const w = world();
    const { d, file } = await withFile(w, 'large file '.repeat(1_200_000));
    let pieces = 0;
    w.google.fault = ({ method }): Fault | undefined => (method === 'PUT' && ++pieces > 1 ? { kind: 'cut', when: 'before' } : undefined);
    expect((await d.sync()).status).toBe('offline');
    await d.restart();
    w.google.fault = undefined;
    const before = w.google.requests.length;
    expect((await d.sync()).status).toBe('idle');
    const after = w.google.requests.slice(before);
    // It asks how far Google got, then sends only the rest.
    expect(after.filter((r) => r.upload === 'resumable' && r.method === 'POST')).toHaveLength(0);
    expect(after.filter((r) => r.method === 'PUT').length).toBeGreaterThan(1);
    expect(w.google.tree(ME)).toHaveLength(1);
    const b = await device(w);
    await b.sync();
    expect((await b.engine.fetchFile(file.id)).size).toBe(file.size);
  });

  it('starts a large upload again when the old one has run out', async () => {
    const w = world();
    const { d } = await withFile(w, 'large file '.repeat(600_000));
    let pieces = 0;
    w.google.fault = ({ method }): Fault | undefined => (method === 'PUT' && ++pieces > 1 ? { kind: 'cut', when: 'before' } : undefined);
    await d.sync();
    w.google.fault = undefined;
    w.forward(8 * 24 * 3600_000);
    expect((await d.sync()).status).toBe('idle');
    expect(w.google.tree(ME)).toHaveLength(1);
  });

  it('moves the Drive copy to the bin after a delete, but gives undo time and brings it back', async () => {
    const { w, d, item } = await withFile();
    await d.sync();
    await d.db.items.remove(item.id);
    await d.sync();
    expect(w.google.tree(ME)).toHaveLength(1);
    w.forward(11 * 60_000);
    await d.sync();
    expect(w.google.tree(ME)).toEqual([]);
    await d.db.items.restore(item.id);
    await d.sync();
    expect(w.google.tree(ME)).toHaveLength(1);
  });

  it('keeps a deleted file in Drive while a note still shows it', async () => {
    const { w, d, paper, file, item } = await withFile();
    const note = await d.db.notes.create({ paperId: paper.id, title: 'Board', body: `![Board](uninote:files/${file.id})` });
    await d.db.items.remove(item.id);
    w.forward(11 * 60_000);
    await d.sync();
    expect(w.google.tree(ME)).toEqual([expect.stringContaining('lecture11.pdf')]);
    await d.db.notes.remove(note.id);
    w.forward(11 * 60_000);
    await d.sync();
    expect(w.google.tree(ME)).toEqual([]);
  });

  it('keeps a deleted file in Drive while a handwritten page still shows it', async () => {
    const { w, d, paper, file, item } = await withFile();
    const notebook = await d.db.notebooks.create({ paperId: paper.id, itemId: null, layout: 'pages', template: 'ruled', colour: 'white' });
    const page = await d.db.inkPages.create({ notebookId: notebook.id, position: 1, template: 'ruled', colour: 'white', width: 595, height: 842 });
    const ink = await d.db.inkChunks.create({ pageId: page.id, startedAt: w.now(), files: [file.id], p0: 'AQ==' });
    await d.db.inkChunks.create({ pageId: page.id, startedAt: w.now(), p0: 'AQ==' });
    // Ink is only read once a file could go to the bin, and then only what holds that file.
    const read: number[] = [];
    const list = d.db.inkChunks.list.bind(d.db.inkChunks);
    d.db.inkChunks.list = async (o) => {
      const found = await list(o);
      read.push(found.length);
      return found;
    };
    await d.sync();
    await d.db.items.remove(item.id);
    expect(read).toEqual([]);
    w.forward(11 * 60_000);
    await d.sync();
    expect(w.google.tree(ME)).toEqual(['UniNote/COMPX101/lecture11.pdf']);
    // A deleted page or notebook can come back, so its pictures stay.
    await d.db.inkPages.remove(page.id);
    await d.db.notebooks.remove(notebook.id);
    w.forward(11 * 60_000);
    await d.sync();
    expect(w.google.tree(ME)).toEqual(['UniNote/COMPX101/lecture11.pdf']);
    expect(new Set(read)).toEqual(new Set([1]));
    // Nothing shows it once the ink itself is gone.
    await d.db.inkChunks.update(ink.id, { files: [] });
    w.forward(11 * 60_000);
    await d.sync();
    expect(w.google.tree(ME)).toEqual([]);
  });

  it('numbers different files that share a name', async () => {
    const { w, d, paper } = await withFile();
    w.forward(1000);
    const { file } = await d.files.add(new Blob(['other']), 'b.pdf');
    await d.db.items.create({ paperId: paper.id, type: 'file', title: 'Lecture 11', fileId: file.id, week: 6 });
    await d.sync();
    expect(w.google.tree(ME)).toEqual(['UniNote/COMPX101/Week 6/Lecture 11 (2).pdf', 'UniNote/COMPX101/Week 6/Lecture 11.pdf']);
  });

  it('counts what it uses', async () => {
    const { d } = await withFile();
    await d.sync();
    const usage = await d.engine.usage();
    expect(usage.files).toBe(8);
    expect(usage.records).toBeGreaterThan(100);
    expect(usage.limit).toBe(15e9);
  });
});
