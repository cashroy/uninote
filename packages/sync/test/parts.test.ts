import { type Database, type NewRecord, newId, TABLE_NAMES } from '@uninote/core';
import { describe, expect, it } from 'vitest';
import type { Fault } from '../src/fake/google';
import { partsOf } from '../src/parts';
import { contents, type Device, device, ME, settle, type World, world } from './helpers';

const MB = 1024 * 1024;
const hidden = (w: World) => [...w.google.user(ME).files.values()].filter((f) => f.space === 'appDataFolder');
const parts = (w: World) => hidden(w).filter((f) => f.appProperties.uninote === 'part');
const lists = (w: World) => hidden(w).filter((f) => f.appProperties.kind === 'snapshot');
const cut = async (db: Database, scale?: number) => {
  const all = [];
  for await (const { hash, text } of partsOf(db, scale)) all.push({ hash, size: text.length });
  return all;
};

/** What a phone bill would show for one device. */
interface Meter {
  up: number;
  down: number;
  largest: number;
  reset(): void;
}

async function metered(w: World, engine: Parameters<typeof device>[1] = {}): Promise<Device & { meter: Meter }> {
  const meter: Meter = { up: 0, down: 0, largest: 0, reset: () => void Object.assign(meter, { up: 0, down: 0, largest: 0 }) };
  const fetch: typeof globalThis.fetch = async (address, init) => {
    const sent = init?.body instanceof Blob ? init.body.size : typeof init?.body === 'string' ? init.body.length : 0;
    meter.up += sent;
    const response = await w.google.fetch(address, init);
    const got = await response.arrayBuffer();
    meter.down += got.byteLength;
    meter.largest = Math.max(meter.largest, sent, got.byteLength);
    return new Response([204, 304].includes(response.status) ? null : got, { status: response.status, headers: response.headers });
  };
  const d = await device(w, {
    ...engine,
    engine: { drive: { fetch, sleep: async (ms) => w.forward(ms), random: w.random, baseUrl: 'https://google.test' }, ...engine.engine },
  });
  return Object.assign(d, { meter });
}

/** Text that compresses about as badly as packed handwriting does. */
function noise(random: () => number, length: number): string {
  const bytes = new Uint8Array((length * 3) / 4);
  for (let i = 0; i < bytes.length; i++) bytes[i] = random() * 256;
  return Buffer.from(bytes).toString('base64');
}

describe('cutting a library into parts', () => {
  const fill = async (db: Database, w: World, large: number, small: number) => {
    await db.write(async (tx) => {
      for (let i = 0; i < small; i++) await tx.tasks.create({ title: `task ${i}` } as NewRecord<'tasks'>);
      for (let i = 0; i < large; i++) await tx.notes.create({ title: `n${i}`, body: noise(w.random, 8000) });
    });
  };

  it('leaves settled parts alone when something is added, edited or grows', async () => {
    const w = world();
    const d = await device(w);
    for (let day = 0; day < 6; day++) {
      await fill(d.db, w, 40, 200);
      w.forward(86_400_000);
    }
    const scale = 1 / 8;
    const before = await cut(d.db, scale);
    expect(before.length).toBeGreaterThan(12);
    for (const { size } of before) expect(size).toBeLessThan(2.1 * MB * scale);
    const changed = async () => {
      const old = new Set(before.map((p) => p.hash));
      return (await cut(d.db, scale)).filter((p) => !old.has(p.hash)).length;
    };
    expect(await changed()).toBe(0);
    const [task] = await d.db.tasks.list();
    await d.db.tasks.update(task!.id, { title: 'edited' });
    expect(await changed()).toBe(1);
    await d.db.notes.create({ title: 'new', body: noise(w.random, 8000) });
    expect(await changed()).toBeLessThanOrEqual(3);
    const old = (await d.db.notes.list())[100]!;
    await d.db.notes.update(old.id, { body: old.body + noise(w.random, 4000) });
    expect(await changed()).toBeLessThanOrEqual(5);
  });

  it('cuts the same parts on two devices that hold the same', async () => {
    const w = world();
    const [a, b] = [await device(w), await device(w)];
    await fill(a.db, w, 30, 100);
    await a.sync();
    await b.sync();
    await fill(b.db, w, 30, 100);
    await settle(w, [a, b], 2);
    expect(await cut(b.db, 1 / 8)).toEqual(await cut(a.db, 1 / 8));
  });

  it('carries every table there is, without naming any', async () => {
    const w = world();
    const [a, b] = [await device(w), await device(w)];
    for (const table of TABLE_NAMES) await (a.db[table] as unknown as { put(id: string, v: object): Promise<unknown> }).put(newId(), { value: table });
    await a.sync();
    await b.sync();
    expect(await contents(b.db)).toEqual(await contents(a.db));
    for (const records of Object.values(await contents(b.db))) expect(records).toHaveLength(1);
  });
});

describe('parts in Drive', () => {
  const small = { compactAfter: 2, partScale: 1 / 256, timing: { partGrace: 60_000 } };
  const busy = async (d: Device, n = 12) => {
    for (let i = 0; i < n; i++) await d.db.notes.create({ title: `n${i}`, body: `${i} `.repeat(200) });
  };

  it('never lists a snapshot whose parts are not all there, and carries on with only the rest', async () => {
    const w = world();
    const a = await device(w, { engine: small });
    await busy(a);
    let uploads = 0;
    w.google.fault = ({ path }): Fault | undefined => (path.startsWith('/upload') && ++uploads > 3 ? { kind: 'cut', when: 'before' } : undefined);
    expect((await a.sync()).status).toBe('offline');
    expect(parts(w)).toHaveLength(3);
    expect(lists(w)).toHaveLength(0);
    // Another device sees nothing yet, rather than half.
    const b = await device(w, { engine: small });
    w.google.fault = undefined;
    await b.sync();
    expect(await b.db.notes.list()).toEqual([]);

    // Even a long wait does not throw away what was already sent.
    w.forward(3600_000);
    const sent = new Set(parts(w).map((p) => p.id));
    await a.restart();
    await a.sync();
    for (const id of sent) expect(parts(w).some((p) => p.id === id)).toBe(true);
    expect(new Set(parts(w).map((p) => p.appProperties.hash)).size).toBe(parts(w).length);
    await b.sync();
    expect(await contents(b.db)).toEqual(await contents(a.db));
  });

  it('shares parts between devices, and keeps one for as long as any snapshot needs it', async () => {
    const w = world();
    const [a, b] = [await device(w, { engine: small }), await device(w, { engine: small })];
    await busy(a);
    await a.sync();
    const first = parts(w).map((p) => p.id);
    await b.sync();
    // The second device has a complete snapshot of its own, made of the first one's parts.
    expect(lists(w)).toHaveLength(2);
    expect(parts(w).map((p) => p.id)).toEqual(first);

    // The first moves on. Its old parts stay, because the second still points to them.
    for (const note of await a.db.notes.list()) await a.db.notes.update(note.id, (n) => ({ body: `${n.body} more` }));
    for (let i = 0; i < 6; i++) {
      await a.db.notes.create({ title: `later ${i}` });
      await a.sync();
      w.forward(120_000);
    }
    expect(parts(w).length).toBeGreaterThan(first.length);
    for (const id of first) expect(parts(w).some((p) => p.id === id)).toBe(true);
    const late = await device(w, { engine: small });
    await late.sync();
    expect(await contents(late.db)).toEqual(await contents(a.db));

    // Once every snapshot has moved on, they go.
    for (let i = 0; i < 8; i++) {
      for (const d of [a, b, late]) {
        await d.db.notes.create({ title: `${d.name} ${i}` });
        await d.sync();
      }
      w.forward(120_000);
    }
    await settle(w, [a, b, late], 3);
    for (const id of first) expect(parts(w).some((p) => p.id === id)).toBe(false);
  });

  it('puts right a part that was deleted by hand, whoever wrote it', async () => {
    const w = world();
    const [a, b] = [await device(w, { engine: small }), await device(w, { engine: small })];
    await busy(a);
    await a.sync();
    await b.sync();
    const gone = parts(w)[1]!;
    w.google.user(ME).files.delete(gone.id);
    const c = await device(w, { engine: small });
    expect((await c.sync()).status).toBe('idle');
    await settle(w, [a, b, c], 4);
    expect(await contents(c.db)).toEqual(await contents(a.db));
    expect(parts(w).some((p) => p.appProperties.hash === gone.appProperties.hash)).toBe(true);
  });

  it('uses nothing from a damaged part', async () => {
    const w = world();
    const a = await device(w, { engine: small });
    await busy(a);
    await a.sync();
    const [bad] = parts(w);
    const good = bad!.bytes;
    bad!.bytes = parts(w)[1]!.bytes;
    const b = await device(w, { engine: small });
    expect(await b.sync()).toMatchObject({ status: 'idle', notes: { unreadable: 1 } });
    bad!.bytes = good;
    await b.sync();
    expect(await contents(b.db)).toEqual(await contents(a.db));
  });
});

describe('a large library', () => {
  it('sends 50 MB once, survives interruptions, and then only sends what changed', async () => {
    const w = world();
    const log: string[] = [];
    const show = (n: number) => (n >= MB ? `${(n / MB).toFixed(2)} MB` : `${(n / 1024).toFixed(1)} KB`);
    const say = (what: string, d: { meter: Meter }) => log.push(`${what.padEnd(58)} up ${show(d.meter.up).padStart(9)}   down ${show(d.meter.down).padStart(9)}`);

    const a = await metered(w, { name: 'laptop' });
    // A hundred written lectures: 16 finished pieces of handwriting each, and the small things around them.
    const block = noise(w.random, 32 * 1024);
    for (let lecture = 0; lecture < 100; lecture++) {
      await a.db.write(async (tx) => {
        for (let i = 0; i < 16; i++) await tx.recordings.create({ p0: `${noise(w.random, 1024)}${lecture}.${i}${block.slice(i * 64)}` } as never);
        for (let i = 0; i < 30; i++) await tx.tasks.create({ title: `Task ${lecture} ${i} ${newId()}` } as NewRecord<'tasks'>);
      });
      w.forward(3600_000);
    }

    // Every eighth upload breaks, one way or another.
    let n = 0;
    w.google.fault = ({ path }): Fault | undefined => (path.startsWith('/upload') && ++n % 8 === 0 ? { kind: 'cut', when: n % 16 ? 'after' : 'before' } : undefined);
    for (let i = 0; i < 40 && (await a.sync()).status !== 'idle'; i++) await a.restart();
    w.google.fault = undefined;
    expect(a.engine.state.status).toBe('idle');
    const total = parts(w).reduce((sum, p) => sum + p.bytes.length, 0);
    const raw = (await cut(a.db)).reduce((sum, p) => sum + p.size, 0);
    log.push(`${show(raw)} of records, ${show(total)} in Drive, in ${parts(w).length} parts, largest ${show(Math.max(...parts(w).map((p) => p.bytes.length)))}`);
    expect(raw).toBeGreaterThan(50 * MB);
    expect(Math.max(...parts(w).map((p) => p.bytes.length))).toBeLessThan(3 * MB);
    say('First device, first sync, with 1 in 8 uploads broken', a);

    const [b, c] = [await metered(w, { name: 'phone' }), await metered(w, { name: 'tablet' })];
    // The tablet loses its connection between parts, and is closed, again and again.
    let reads = 0;
    w.google.fault = ({ method, path }): Fault | undefined => (method === 'GET' && /files\/./.test(path) && ++reads % 9 === 0 ? { kind: 'cut', when: 'halfway' } : undefined);
    for (let i = 0; i < 40 && (await c.sync()).status !== 'idle'; i++) await c.restart();
    w.google.fault = undefined;
    await b.sync();
    say('Second device joins', b);
    say('Third device joins, with 1 in 9 downloads broken', c);
    expect(b.meter.up).toBeLessThan(0.1 * MB);
    expect(b.meter.down).toBeLessThan(total * 1.1);
    expect(c.meter.down).toBeLessThan(total * 1.6);
    expect(parts(w).reduce((sum, p) => sum + p.bytes.length, 0)).toBe(total);

    const everyone = [a, b, c];
    const reset = () => everyone.forEach((d) => d.meter.reset());
    reset();
    const [task] = await b.db.tasks.list();
    await b.db.tasks.update(task!.id, { title: 'A small edit' });
    await b.sync();
    say('Small edit: the device that made it', b);
    await a.sync();
    say('Small edit: a device that hears of it', a);
    expect(b.meter.up).toBeLessThan(10_000);
    expect(a.meter.down).toBeLessThan(200_000);
    await c.sync();

    // Enough edits for a new snapshot of the whole library.
    reset();
    const before = new Set(parts(w).map((p) => p.id));
    const list = () => lists(w).find((f) => f.appProperties.writer === b.db.deviceId)!.id;
    const old = list();
    let edits = 0;
    while (list() === old && edits < 200) {
      await b.db.tasks.update(task!.id, { title: `Edit ${++edits}` });
      await b.sync();
    }
    const fresh = parts(w).filter((p) => !before.has(p.id));
    log.push(`New snapshot after ${edits} small edits: ${fresh.length} of ${parts(w).length} parts are new, ${show(fresh.reduce((sum, p) => sum + p.bytes.length, 0))}`);
    expect(fresh.length).toBeLessThanOrEqual(2);
    say(`${edits} edits and a new snapshot: the device that made them`, b);
    a.meter.reset();
    await a.sync();
    say('… a device that hears of all of it at once', a);
    expect(a.meter.down).toBeLessThan(0.5 * MB);
    await c.sync();

    // One more lecture.
    reset();
    for (let i = 0; i < 16; i++) {
      await c.db.recordings.create({ p0: noise(w.random, 32 * 1024) } as never);
      await c.sync();
      await b.sync();
    }
    say('One more lecture (0.4 MB): the device it is written on', c);
    say('… a device that follows along', b);
    await a.sync();
    expect(c.meter.up).toBeLessThan(1 * MB);
    for (const d of [b, c]) expect(await contents(d.db)).toEqual(await contents(a.db));
    if (process.env.SYNC_VERBOSE) process.stdout.write(`${log.join('\n')}\n`);
    for (const d of everyone) d.engine.stop();
  }, 120_000);
});
