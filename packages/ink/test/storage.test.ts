import 'fake-indexeddb/auto';
import { type Change, type Database, newId, openDatabase, type Patch } from '@uninote/core';
import { describe, expect, it } from 'vitest';
import { type ChunkData, type PartKey, partKeys } from '../src/chunks';
import { packPart, settle, thin, unpackPart } from '../src/codec';
import { distanceToSegment } from '../src/geometry';
import { dice, writePages } from '../src/sample';
import { deletePage, loadDoc, PageSession, rescuePages, tidyPage } from '../src/session';
import { type Element, type ElementId, type NewElement, STRIDE, type Stroke } from '../src/types';
import type { PageDoc } from '../src/doc';

const T0 = 1_800_000_000_000;
const strokes = (words = 20, seed = 1) => writePages({ words, seed })[0]!.map((e) => (e.kind === 'stroke' ? { ...e, points: thin(e.points) } : e));
const open = () => openDatabase({ name: `ink-${newId()}` });
/** What is on a page, whatever ids it has. */
const contents = (all: readonly (Element | NewElement)[]) =>
  all.map((e) => JSON.stringify(Object.entries({ ...e, id: '', points: e.kind === 'stroke' ? [...e.points] : 0 }).sort(([a], [b]) => (a < b ? -1 : 1)))).sort();
const settled = (list: readonly NewElement[]) => contents(list.map(settle));
const ink = (changes: readonly Change[]) => changes.filter((c) => c.table === 'inkChunks');

describe('packing', () => {
  it('gives back every kind of element', () => {
    const base = { at: T0 + 1230, layer: 1 as const };
    const list: Element[] = [
      { ...strokes(1)[0]!, id: 'c:0' } as Stroke,
      { ...base, id: 'c:1', kind: 'tape', colour: '#d8a53a', x1: 10.5, y1: 20, x2: 200, y2: 20, width: 24 },
      { ...base, id: 'c:2', kind: 'text', x: 1, y: 2, width: 200, size: 16, colour: '#1f5fbf', text: 'Tēnā koe, x² ≤ 4\nline two' },
      { ...base, id: 'c:5', kind: 'image', x: -4, y: 8, width: 100, height: 50, file: 'a'.repeat(64) },
      { ...base, id: 'c:900', kind: 'link', x: 0, y: 0, width: 160, to: 'item1?page=3', label: 'Lecture 3' },
    ];
    const back = unpackPart(packPart({ add: list, remove: ['c:3', 'c:4', 'other:7', 'other:9'] }, 'c', T0), 'c', T0);
    expect(back.unknown).toBe(0);
    expect(back.remove.sort()).toEqual(['c:3', 'c:4', 'other:7', 'other:9']);
    expect(back.add.map((e) => e.id)).toEqual(list.map((e) => e.id));
    expect(contents(back.add)).toEqual(settled(list));
    // What comes back packs to the same thing, so repeated tidying never drifts.
    expect(contents(unpackPart(packPart(back, 'c', T0), 'c', T0).add)).toEqual(contents(back.add));
  });

  it('survives wild values', () => {
    const random = dice(4);
    const wild = Array.from({ length: 200 }, (_, n): Element => {
      const points = new Float32Array((1 + Math.floor(random() * 9)) * STRIDE);
      for (let i = 0, t = 0; i < points.length; i += STRIDE) points.set([(random() - 0.5) * 60_000, (random() - 0.5) * 60_000, random(), random() * 1.57, random() * 6.28, (t += random() * 60_000)], i);
      return { id: `c:${n}`, kind: 'stroke', layer: 0, at: Math.floor(T0 + (random() - 0.5) * 1e10), shape: 'free', style: { tool: 'pencil', colour: '#abcdef', width: 0.3 }, points };
    });
    expect(contents(unpackPart(packPart({ add: wild, remove: [] }, 'c', T0), 'c', T0).add)).toEqual(settled(wild));
  });

  it('leaves out samples without moving the line', () => {
    for (const e of writePages({ words: 60 }).flat() as Omit<Stroke, 'id'>[]) {
      const small = thin(e.points);
      expect(small.length).toBeLessThan(e.points.length);
      for (let i = 0; i < e.points.length; i += STRIDE) {
        let least = Infinity;
        for (let k = STRIDE; k < small.length; k += STRIDE) least = Math.min(least, distanceToSegment(e.points[i]!, e.points[i + 1]!, small[k - STRIDE]!, small[k - STRIDE + 1]!, small[k]!, small[k + 1]!));
        expect(least).toBeLessThanOrEqual(0.101);
      }
    }
  });

  it('skips a kind from a newer version, and does not pretend to read a newer format', () => {
    const bytes = Uint8Array.from(atob(packPart({ add: strokes(1).map((e, n) => ({ ...e, id: `c:${n}` }) as Element), remove: [] }, 'c', T0)), (c) => c.charCodeAt(0));
    const count = unpackPart(btoa(String.fromCharCode(...bytes)), 'c', T0).add.length;
    const more = Uint8Array.from([...bytes, 77, 3, 1, 2, 3]);
    expect(unpackPart(btoa(String.fromCharCode(...more)), 'c', T0)).toMatchObject({ unknown: 1, add: { length: count } });
    bytes[0] = 2;
    expect(() => unpackPart(btoa(String.fromCharCode(...bytes)), 'c', T0)).toThrow('newer version');
  });
});

describe('a page', () => {
  it('is all there after closing and opening again', async () => {
    const db = await open();
    const s = await PageSession.open(db, 'page');
    const list = strokes(40);
    for (const e of list) s.doc.change([e]);
    await s.close();
    expect(contents((await loadDoc(db, 'page')).all())).toEqual(settled(list));
  });

  it('saves by itself within a second', async () => {
    const db = await open();
    const s = await PageSession.open(db, 'page');
    s.doc.change([strokes(1)[0]!]);
    expect(s.state).toBe('saving');
    await new Promise((r) => setTimeout(r, 700));
    expect(s.state).toBe('saved');
    expect((await loadDoc(db, 'page')).size).toBe(1);
  });

  it('keeps ink and tries again when a write fails', async () => {
    const db = await open();
    const s = await PageSession.open(db, 'page');
    const write = db.write.bind(db);
    db.write = () => Promise.reject(new Error('disk full'));
    s.doc.change([strokes(1)[0]!]);
    await s.flush();
    expect(s.state).toBe('failed');
    db.write = write;
    s.doc.change([strokes(1)[1]!]);
    await s.flush();
    expect((await loadDoc(db, 'page')).size).toBe(2);
  });

  it('undoes and redoes across moves, erasing and saves', async () => {
    const db = await open();
    const s = await PageSession.open(db, 'page');
    const [a, b, c] = strokes(3) as [NewElement, NewElement, NewElement];
    const states = [contents(s.doc.all())];
    const step = (add: NewElement[], remove: string[] = []) => {
      const made = s.doc.change(add, remove);
      states.push(contents(s.doc.all()));
      return made;
    };
    const [first] = step([a]);
    const [second] = step([b]);
    await s.flush();
    const [moved] = step([{ ...a, at: a.at, layer: 1 }], [first!.id]);
    step([c]);
    await s.flush();
    step([], [second!.id, moved!.id]);
    for (let i = states.length - 2; i >= 0; i--) {
      expect(s.doc.undo()).toBe(true);
      await s.flush();
      expect(contents(s.doc.all())).toEqual(states[i]);
    }
    expect(s.doc.undo()).toBe(false);
    for (let i = 1; i < states.length; i++) {
      expect(s.doc.redo()).toBe(true);
      expect(contents(s.doc.all())).toEqual(states[i]);
    }
    await s.close();
    expect(contents((await loadDoc(db, 'page')).all())).toEqual(states.at(-1));
  });

  it('writes nothing for a stroke that is undone before it was saved', async () => {
    const db = await open();
    const s = await PageSession.open(db, 'page');
    s.doc.change([strokes(1)[0]!]);
    s.doc.undo();
    await s.close();
    expect(await db.inkChunks.list()).toEqual([]);
  });

  it('shows what another window writes on the same page, at once', async () => {
    const db = await open();
    const [one, two] = [await PageSession.open(db, 'page'), await PageSession.open(db, 'page')];
    one.doc.change(strokes(4));
    await one.flush();
    await new Promise((r) => setTimeout(r, 30));
    expect(contents(two.doc.all())).toEqual(contents(one.doc.all()));
    two.doc.change([], two.doc.all().slice(0, 3).map((e) => e.id));
    await two.flush();
    await new Promise((r) => setTimeout(r, 30));
    expect(one.doc.size).toBe(two.doc.size);
  });

  it('makes room when most of it is erased, without changing what is there', async () => {
    const db = await open();
    const s = await PageSession.open(db, 'page');
    const list = strokes(150);
    for (let i = 0; i < list.length; i += 8) {
      s.doc.change(list.slice(i, i + 8));
      await s.flush();
    }
    s.doc.change([], s.doc.all().filter((_, i) => i % 8 > 1).map((e) => e.id));
    await s.flush();
    const size = async () => JSON.stringify(await db.inkChunks.list()).length;
    const [before, was] = [await size(), contents(s.doc.all())];
    await s.close();
    expect(await size()).toBeLessThan(before * 0.6);
    expect(contents((await loadDoc(db, 'page')).all())).toEqual(was);
  });
});

describe('two devices', () => {
  const sync = async (from: Database, to: Database, shuffle?: () => number) => {
    const changes = await from.log.since(0);
    if (shuffle) changes.sort(() => shuffle() - 0.5);
    await to.applyChanges(changes);
  };

  it('writing on the same page offline lose nothing, in any order', async () => {
    const random = dice(9);
    for (let round = 0; round < 6; round++) {
      const [a, b] = [await open(), await open()];
      const start = await PageSession.open(a, 'page');
      start.doc.change(strokes(10, 50));
      await start.close();
      await sync(a, b);

      // Both write, erase, move and undo at random, with no connection.
      const expected = { removed: new Set<string>(), added: [] as string[] };
      for (const db of [a, b]) {
        const s = await PageSession.open(db, 'page');
        for (const e of strokes(15, 100 + round * 2 + (db === a ? 0 : 1))) {
          s.doc.change([e]);
          const all = s.doc.all();
          const any = all[Math.floor(random() * all.length)]!;
          const what = random();
          if (what < 0.15) s.doc.change([], [any.id]);
          else if (what < 0.25) s.doc.change([{ ...any, layer: 1 }], [any.id]);
          else if (what < 0.35) s.doc.undo();
          if (random() < 0.4) await s.flush();
        }
        await s.flush();
        const mine = s.doc;
        for (const e of mine.all()) expected.added.push(e.id);
        for (const e of (await loadDoc(db, 'page')).all()) expect(mine.get(e.id)).toBeDefined();
        for (const c of (await db.inkChunks.list()) as ChunkData[]) for (const k of partKeys(c)) unpackPart(c[k]!, c.id, c.startedAt).remove.forEach((id) => expected.removed.add(id));
        await s.close();
      }
      await sync(a, b, random);
      await sync(b, a, random);
      await sync(a, b, random);
      const [onA, onB] = [await loadDoc(a, 'page'), await loadDoc(b, 'page')];
      const want = [...new Set(expected.added)].filter((id) => !expected.removed.has(id)).sort();
      expect(onA.all().map((e) => e.id).sort()).toEqual(want);
      expect(onB.all().map((e) => e.id).sort()).toEqual(want);
      expect(contents(onA.all())).toEqual(contents(onB.all()));
    }
  });

  it('do not bring back erased strokes when one of them tidies without knowing', async () => {
    const [a, b] = [await open(), await open()];
    const s = await PageSession.open(a, 'page');
    s.doc.change(strokes(80));
    await s.close();
    await sync(a, b);
    const ids = s.doc.all().map((e) => e.id);
    const erase = async (db: Database, list: string[]) => {
      const doc = await PageSession.open(db, 'page');
      doc.doc.change([], list);
      await doc.flush();
      await tidyPage(db, 'page', doc.doc);
    };
    await erase(a, ids.slice(0, Math.floor(ids.length * 0.6)));
    await erase(b, ids.slice(Math.floor(ids.length * 0.4)));
    await sync(a, b);
    await sync(b, a);
    expect((await loadDoc(a, 'page')).size).toBe(0);
    expect((await loadDoc(b, 'page')).size).toBe(0);
  });

  it('make room on the same writing, each knowing of different erasures, while its owner is still adding', async () => {
    let shrunk = 0;
    for (let round = 0; round < 25; round++) {
      const random = dice(700 + round);
      const pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)]!;
      const devices = await Promise.all(Array.from({ length: 2 + (round % 2) }, open));
      const owner = await PageSession.open(devices[0]!, 'page');
      const sessions = [owner];
      // What is true whatever the devices have heard so far.
      const made = new Map<ElementId, string>();
      const erased = new Set<ElementId>();
      const list = strokes(24, 300 + round);
      const text = (e: Element) => contents([e])[0]!;
      const note = (doc: PageDoc) => doc.all().forEach((e) => made.set(e.id, text(e)));
      const write = () => {
        const s = pick(sessions);
        s.doc.change(list.splice(0, 1 + Math.floor(random() * 5)));
        note(s.doc);
      };
      const erase = (s: PageSession, share: number) => {
        const ids = s.doc.all().filter(() => random() < share).map((e) => e.id);
        s.doc.change([], ids);
        ids.forEach((id) => erased.add(id));
      };
      const undo = (s: PageSession) => {
        const before = new Set(s.doc.all().map((e) => e.id));
        if (!s.doc.undo()) return;
        for (const id of before) if (!s.doc.get(id)) erased.add(id);
        note(s.doc);
      };
      const some = async () => {
        const [from, to] = [pick(devices), pick(devices)];
        if (from === to) return;
        // Not everything gets through, and not in order.
        const changes = (await from.log.since(0)).filter(() => random() < 0.7).sort(() => random() - 0.5);
        await to.applyChanges(changes);
      };
      const room = async (i: number) => {
        await sessions[i]!.flush();
        // Any device may do this at any time, with whatever it knows.
        const before = JSON.stringify(await devices[i]!.inkChunks.list()).length;
        await tidyPage(devices[i]!, 'page', sessions[i]!.doc, 1);
        if (JSON.stringify(await devices[i]!.inkChunks.list()).length < before) shrunk++;
      };

      for (let i = 0; i < 4; i++) {
        owner.doc.change(list.splice(0, 8));
        await owner.flush();
      }
      note(owner.doc);
      for (const db of devices.slice(1)) {
        await db.applyChanges(await devices[0]!.log.since(0));
        sessions.push(await PageSession.open(db, 'page'));
      }
      for (let turn = 0; turn < 22; turn++) {
        const i = Math.floor(random() * devices.length);
        const what = random();
        if (what < 0.25 && list.length) write();
        else if (what < 0.5) erase(sessions[i]!, 0.45);
        else if (what < 0.62) undo(sessions[i]!);
        else if (what < 0.82) await room(i);
        else await some();
        if (random() < 0.5) await sessions[i]!.flush();
      }
      // All of them make room without having heard from each other, then everything arrives.
      await Promise.all(sessions.map((s) => s.flush()));
      for (const i of devices.keys()) await room(i);
      for (const s of sessions) await s.close();
      for (let pass = 0; pass < 2; pass++) for (const from of devices) for (const to of devices) if (from !== to) await sync(from, to, random);
      const want = [...made].filter(([id]) => !erased.has(id)).sort(([a], [b]) => (a < b ? -1 : 1));
      for (const db of devices) {
        const got = (await loadDoc(db, 'page')).all().map((e) => [e.id, text(e)] as const).sort(([a], [b]) => (a < b ? -1 : 1));
        expect(got, `round ${round}`).toEqual(want);
        // Again with everything known, and it is still all there.
        await tidyPage(db, 'page', await loadDoc(db, 'page'), 1);
        expect((await loadDoc(db, 'page')).size).toBe(want.length);
      }
    }
    expect(shrunk).toBeGreaterThan(50);
  });

  it('leave writing from a newer app exactly as it is, while making room and syncing', async () => {
    const [newer, older] = [await open(), await open()];
    const s = await PageSession.open(newer, 'page');
    for (const part of [0, 1, 2, 3, 4, 5]) {
      s.doc.change(strokes(12, 40 + part));
      await s.flush();
    }
    const [chunk] = (await newer.inkChunks.list()) as ChunkData[];
    // Changes a newer app might make: a new format, a kind we lack, more in an entry, and a pen we lack.
    const bytes = (key: PartKey) => Uint8Array.from(atob(chunk![key]!), (c) => c.charCodeAt(0));
    const base64 = (list: Iterable<number>) => btoa(String.fromCharCode(...list));
    const format = bytes('p1');
    format[0] = 2;
    const kind = [...bytes('p2'), 77, 3, 1, 2, 3];
    // The first entry is version, kind, length, contents. Its length is under 128 or takes two bytes.
    const p3 = bytes('p3');
    const [size, wide] = p3[2]! < 128 ? [p3[2]!, 1] : [(p3[2]! & 127) | (p3[3]! << 7), 2];
    const grown = [...p3.slice(0, 2), ((size + 2) & 127) | 128, (size + 2) >> 7, ...p3.slice(2 + wide, 2 + wide + size), 9, 9, ...p3.slice(2 + wide + size)];
    const tape: Element = { id: `${chunk!.id}:9000`, kind: 'tape', layer: 0, at: T0, colour: '#d8a53a', x1: 0, y1: 0, x2: 9, y2: 0, width: 9 };
    const layer = Uint8Array.from(atob(packPart({ add: [tape], remove: [] }, chunk!.id, T0)), (c) => c.charCodeAt(0));
    const strange = { p1: base64(format), p2: base64(kind), p3: base64(grown), p90: base64(layer), q0: 'something new' };
    await newer.inkChunks.update(chunk!.id, strange as Patch<'inkChunks'>);
    await sync(newer, older);

    const o = await PageSession.open(older, 'page');
    expect(o.doc.newer).toBe(true);
    // What it can read, it shows: everything but the part in the new format.
    expect(o.doc.all().some((e) => e.id === tape.id)).toBe(true);
    const shown = o.doc.size;
    expect(shown).toBeGreaterThan(100);
    o.doc.change([], o.doc.all().map((e) => e.id));
    o.doc.change(strokes(3, 90));
    await o.close();
    const after = ((await older.inkChunks.list()) as ChunkData[]).find((c) => c.id === chunk!.id)! as ChunkData & { q0: string };
    // It did make room, but only in the parts it fully understands.
    expect(after.p0!.length + after.p4!.length + after.p5!.length).toBeLessThan((chunk!.p0!.length + chunk!.p4!.length + chunk!.p5!.length) / 10);
    expect([after.p1, after.p2, after.p3, after.q0]).toEqual([strange.p1, strange.p2, strange.p3, strange.q0]);

    // And nothing it sends back disturbs them on the device that understands them.
    await sync(older, newer);
    const back = ((await newer.inkChunks.list()) as ChunkData[]).find((c) => c.id === chunk!.id)! as ChunkData & { q0: string };
    expect([back.p1, back.p2, back.p3, back.q0]).toEqual([strange.p1, strange.p2, strange.p3, strange.q0]);
  });

  it('get the same page from a snapshot as from the log', async () => {
    const [a, b] = [await open(), await open()];
    const s = await PageSession.open(a, 'page');
    s.doc.change(strokes(30));
    s.doc.change([], [s.doc.all()[2]!.id]);
    await s.close();
    await b.applySnapshot(await a.log.snapshot());
    expect(contents((await loadDoc(b, 'page')).all())).toEqual(contents(s.doc.all()));
  });

  it('bring back a page deleted on one while the other was writing on it', async () => {
    const [a, b] = [await open(), await open()];
    const page = await a.inkPages.create({ notebookId: 'n', position: 1, width: 595, height: 842 });
    const quiet = await a.inkPages.create({ notebookId: 'n', position: 2, width: 595, height: 842 });
    await sync(a, b);
    const s = await PageSession.open(b, page.id);
    s.doc.change(strokes(2));
    await s.close();
    await deletePage(a, page.id);
    await deletePage(a, quiet.id);
    await sync(b, a);
    await sync(a, b);
    for (const db of [a, b]) {
      await rescuePages(db, 'n');
      expect((await db.inkPages.list()).map((p) => p.id)).toEqual([page.id]);
    }
  });

  it('log each stroke only once', async () => {
    const db = await open();
    const s = await PageSession.open(db, 'page');
    for (const e of strokes(30)) {
      s.doc.change([e]);
      await s.flush();
    }
    await s.close();
    const parts = ink(await db.log.since(0)).flatMap((c) => partKeys(c.fields).map((k) => `${c.recordId}/${k}`));
    expect(new Set(parts).size).toBe(parts.length);
    expect(parts.length).toBe(strokes(30).length);
  });
});
