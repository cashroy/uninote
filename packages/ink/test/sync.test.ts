import { type Migration, MIGRATIONS, TABLE_NAMES, TABLES } from '@uninote/core';
import { expect, it } from 'vitest';
import { type Device, device, ME, settle, world } from '../../sync/test/helpers';
import { dice, writePages } from '../src/sample';
import { loadDoc, PageSession, tidyPage } from '../src/session';
import type { Element, NewElement } from '../src/types';

/** Handwriting through the real sync engine, with a pretend Google Drive. */

const words = (n: number, seed: number) => writePages({ words: n, seed })[0]!;
const picture = (file: string): NewElement => ({ kind: 'image', layer: 0, at: 1_800_000_000_000, file, x: 40, y: 40, width: 200, height: 100 });
/** Everything on the page except where stored points were rounded: ids, kinds, places and pictures. */
const page = async (d: Device, id: string) => (await loadDoc(d.db, id)).all().map((e: Element) => JSON.stringify({ ...e, points: e.kind === 'stroke' ? [...e.points] : 0 })).sort();

async function notebook(d: Device) {
  const paper = await d.db.papers.create({ name: 'COMPX101' });
  const book = await d.db.notebooks.create({ paperId: paper.id, itemId: null, layout: 'pages', template: 'ruled', colour: 'white' });
  await d.db.items.create({ paperId: paper.id, type: 'notebook', title: 'Recursion', notebookId: book.id });
  return d.db.inkPages.create({ notebookId: book.id, position: 1, template: 'ruled', colour: 'white', width: 595, height: 842 });
}

it('joins what two devices wrote on one page offline, with a picture', async () => {
  const w = world();
  const [a, b] = [await device(w, { name: 'a' }), await device(w, { name: 'b' })];
  const { id } = await notebook(a);
  const first = await PageSession.open(a.db, id);
  const old = first.doc.change(words(6, 1)).map((e) => e.id);
  await first.close();
  await settle(w, [a, b]);
  expect(await page(b, id)).toEqual(await page(a, id));

  a.online = b.online = false;
  const [mine, theirs] = [await PageSession.open(a.db, id), await PageSession.open(b.db, id)];
  const added = [...mine.doc.change(words(8, 2)), ...theirs.doc.change(words(8, 3))].map((e) => e.id);
  // One adds a picture and the other rubs out some old writing.
  const { file } = await a.files.add(new Blob(['a photo of the board'], { type: 'image/png' }), 'board.png');
  const [shown] = mine.doc.change([picture(file.id)]);
  theirs.doc.change([], old.slice(0, 5));
  await Promise.all([mine.close(), theirs.close()]);
  expect(await a.sync()).toMatchObject({ status: 'offline' });
  expect((await loadDoc(b.db, id)).get(shown!.id)).toBeUndefined();

  a.online = b.online = true;
  await settle(w, [a, b]);
  for (const d of [a, b]) {
    const ids = (await loadDoc(d.db, id)).all().map((e) => e.id).sort();
    expect(ids).toEqual([...old.slice(5), ...added, shown!.id].sort());
  }
  expect(await page(b, id)).toEqual(await page(a, id));

  // The picture is only in Drive for the second device until it is opened.
  const record = (await b.db.files.get(file.id))!;
  expect(await b.files.read(record)).toBeUndefined();
  b.files.source = (hash) => b.engine.fetchFile(hash);
  expect(await (await b.files.open(record))!.text()).toBe('a photo of the board');
  expect(w.google.tree(ME)).toEqual([expect.stringMatching(/board\.png$/)]);
});

it('ends the same on three devices after long random use, with making room in between', async () => {
  const random = dice(12);
  const w = world({ seed: 5 });
  const devices = [await device(w), await device(w), await device(w)];
  const { id } = await notebook(devices[0]!);
  await settle(w, devices);
  const live = new Set<string>();
  for (let round = 0; round < 24; round++) {
    const d = devices[Math.floor(random() * 3)]!;
    d.online = random() > 0.4;
    const s = await PageSession.open(d.db, id);
    for (const e of s.doc.change(words(1 + Math.floor(random() * 3), round + 10))) live.add(e.id);
    const all = s.doc.all();
    const gone = random() > 0.5 ? [all[Math.floor(random() * all.length)]!.id] : [];
    s.doc.change([], gone);
    for (const one of gone) live.delete(one);
    await s.close();
    if (random() > 0.6) await tidyPage(d.db, id, await loadDoc(d.db, id), 2);
    w.forward(60_000);
    await d.sync();
  }
  for (const d of devices) d.online = true;
  await settle(w, devices);
  for (const d of devices) expect((await loadDoc(d.db, id)).all().map((e) => e.id).sort()).toEqual([...live].sort());
});

/** Runs `work` as the first version of the app, which had never heard of handwriting. */
async function asVersion1<T>(work: () => Promise<T>): Promise<T> {
  const tables = TABLES as unknown as Record<string, unknown>;
  const [names, all] = [[...TABLE_NAMES], { ...tables }];
  for (const name of ['notebooks', 'inkPages', 'inkChunks'] as const) {
    delete tables[name];
    TABLE_NAMES.splice(TABLE_NAMES.indexOf(name), 1);
  }
  try {
    return await work();
  } finally {
    TABLE_NAMES.splice(0, Infinity, ...names);
    for (const name of names) delete tables[name];
    Object.assign(tables, all);
  }
}

it('brings in ink that a device skipped before its app was updated', async () => {
  const w = world();
  const a = await device(w);
  const { id } = await notebook(a);
  const write = async (seed: number) => {
    const s = await PageSession.open(a.db, id);
    s.doc.change(words(6, seed));
    await s.close();
    await a.sync();
  };
  await write(4);

  const options: { migrations?: Migration[] } = { migrations: [MIGRATIONS[0]!] };
  const old = await asVersion1(async () => {
    const d = await device(w, options);
    expect(d.db.schema).toBe(1);
    expect([...d.db.idb.objectStoreNames]).not.toContain('inkChunks');
    expect(await d.sync()).toMatchObject({ status: 'idle', notes: { needsUpdate: true } });
    await d.db.papers.create({ name: 'STATS111' });
    return d;
  });
  // More is written, so the old app skips a whole copy of the library and then single changes too.
  await write(5);
  await asVersion1(() => old.sync());
  await a.sync();
  // The owner updates the app. Nothing new is written anywhere.
  delete options.migrations;
  await old.restart();
  expect(old.db.schema).toBe(MIGRATIONS.length);
  expect(await old.db.inkChunks.list()).toEqual([]);
  await old.sync();
  expect((await page(old, id)).length).toBeGreaterThan(0);
  expect(await page(old, id)).toEqual(await page(a, id));
  expect((await old.db.papers.list()).map((p) => p.name).sort()).toEqual(['COMPX101', 'STATS111']);
});
