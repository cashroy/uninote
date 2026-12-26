import { describe, expect, it, vi } from 'vitest';
import { type Change, newId, openDatabase, RecordNotFoundError, TABLE_NAMES, watch } from '../src/index';
import { device, fakeTime, send } from './helpers';

const item = (paperId: string, title = 'x') => ({ paperId, title, type: 'file' as const });

describe('reading and writing', () => {
  it('fills defaults and base fields', async () => {
    const db = await device();
    const paper = await db.papers.create({ name: 'COMPX101' });
    expect(paper).toMatchObject({ name: 'COMPX101', title: '', colour: 'blue', archivedAt: null, deletedAt: null, deviceId: db.deviceId });
    expect(await db.papers.get(paper.id)).toEqual(paper);
    expect(Object.keys(paper).filter((k) => k.startsWith('_'))).toEqual([]);
  });

  it('has every table in the plan', () => {
    expect([...TABLE_NAMES].sort()).toEqual(
      ('papers, shares, devices, terms, items, notes, files, summaries, tasks, events, classes, assessments, decks, cards, reviews, ' +
        'quizzes, attempts, recordings, focusSessions, settings, notebooks, inkPages, inkChunks').split(', ').sort(),
    );
  });

  it('lists by index, by null, and by range', async () => {
    const db = await device();
    await db.tasks.create({ title: 'a', paperId: 'p', dueDate: '2027-03-01' });
    await db.tasks.create({ title: 'b', paperId: 'p', dueDate: '2027-03-09', kind: 'exam' });
    await db.tasks.create({ title: 'c' });
    const titles = async (o: Parameters<typeof db.tasks.list>[0]) => (await db.tasks.list(o)).map((t) => t.title).sort();
    expect(await titles({ where: { paperId: 'p' } })).toEqual(['a', 'b']);
    expect(await titles({ where: { paperId: null } })).toEqual(['c']);
    expect(await titles({ range: { field: 'dueDate', from: '2027-03-01', to: '2027-03-05' } })).toEqual(['a']);
    expect(await titles({ range: { field: 'dueDate', from: '2027-03-02' } })).toEqual(['b']);
    expect(await titles({ range: { field: 'dueDate', from: '2027-04-01', to: '2027-03-01' } })).toEqual([]);
  });

  it('logs only the fields that changed, and nothing when nothing did', async () => {
    const db = await device();
    const { id } = await db.papers.create({ name: 'One' });
    await db.papers.update(id, { name: 'Two', title: '' });
    await db.papers.update(id, { name: 'Two' });
    const [, update, ...rest] = await db.log.since(0);
    expect(update!.fields).toEqual({ name: 'Two' });
    expect(rest).toEqual([]);
  });

  it('updates from the current value without losing a write', async () => {
    const db = await device();
    const { id } = await db.focusSessions.create({ startedAt: 1 });
    await Promise.all(Array.from({ length: 20 }, () => db.focusSessions.update(id, (s) => ({ minutes: s.minutes + 1 }))));
    expect((await db.focusSessions.get(id))!.minutes).toBe(20);
  });

  it('lands everything or nothing', async () => {
    const db = await device();
    await expect(
      db.write(async (tx) => {
        await tx.papers.create({ name: 'A' });
        throw new Error('stop');
      }),
    ).rejects.toThrow('stop');
    expect(await db.papers.list()).toEqual([]);
    expect(await db.log.since(0)).toEqual([]);
    await db.papers.create({ name: 'B' });
    expect(await db.papers.list()).toHaveLength(1);
  });

  it('refuses values that could not sync', async () => {
    const db = await device();
    await expect(db.settings.create({ value: new Date() })).rejects.toThrow('settings.value');
    await expect(db.settings.create({ value: { deep: [NaN] } })).rejects.toThrow('settings.value.deep[0]');
    await expect(db.papers.update('missing', { name: 'x' })).rejects.toBeInstanceOf(RecordNotFoundError);
  });

  it('never gives two writes the same stamp, even from two tabs with a stopped clock', async () => {
    const name = `test-${newId()}`;
    const time = fakeTime();
    const [one, two] = [await openDatabase({ name, now: time.now }), await openDatabase({ name, now: time.now })];
    expect(one.deviceId).toBe(two.deviceId);
    await Promise.all(Array.from({ length: 30 }, (_, i) => (i % 2 ? one : two).papers.create({ name: String(i) })));
    const stamps = (await one.log.since(0)).map((c) => c.at);
    expect(new Set(stamps).size).toBe(30);
    expect([...stamps].sort()).toEqual(stamps);
  });

  it('keeps moving forward after a restart with the clock set back', async () => {
    const name = `test-${newId()}`;
    const time = fakeTime();
    const first = await openDatabase({ name, now: time.now });
    const { id } = await first.papers.create({ name: 'Old' });
    first.close();
    time.forward(-86_400_000);
    const again = await openDatabase({ name, now: time.now });
    expect(again.deviceId).toBe(first.deviceId);
    await again.papers.update(id, { name: 'New' });
    const [a, b] = await again.log.since(0);
    expect(b!.at > a!.at).toBe(true);
  });
});

describe('deleting', () => {
  it('leaves a tombstone, hides it, and can bring it back', async () => {
    const db = await device();
    const { id } = await db.notes.create({ body: 'keep me' });
    await db.notes.remove(id);
    expect(await db.notes.get(id)).toBeUndefined();
    expect(await db.notes.list()).toEqual([]);
    expect((await db.notes.list({ deleted: 'only' }))[0]).toMatchObject({ id, body: 'keep me' });
    const gone = (await db.notes.get(id, { deleted: 'include' }))!;
    expect(gone.deletedAt).toBeTruthy();
    await db.notes.restore(id);
    expect(await db.notes.get(id)).toMatchObject({ body: 'keep me', deletedAt: null });
  });

  it('keeps text typed after another device deleted the note, without bringing the note back', async () => {
    const db = await device();
    const { id } = await db.notes.create({ body: 'one' });
    await db.notes.remove(id);
    await db.notes.update(id, { body: 'two' });
    expect(await db.notes.get(id)).toBeUndefined();
    expect((await db.notes.get(id, { deleted: 'include' }))!.body).toBe('two');
  });

  it('reuses an id after a delete, but not while the record exists', async () => {
    const db = await device();
    await db.files.create({ id: 'h', name: 'a.pdf', size: 1 });
    await expect(db.files.create({ id: 'h', name: 'b.pdf', size: 1 })).rejects.toThrow('already exists');
    await db.files.remove('h');
    expect(await db.files.create({ id: 'h', name: 'b.pdf', size: 1 })).toMatchObject({ name: 'b.pdf', deletedAt: null });
  });
});

describe('syncing two devices', () => {
  it('settles on the same data both ways, and deletes travel', async () => {
    const time = fakeTime();
    const [a, b] = [await device({ now: time.now }), await device({ now: time.now })];
    const paper = await a.papers.create({ name: 'One' });
    const doomed = await a.items.create(item(paper.id));
    const first = await send(a, b);
    time.forward(1000);
    await a.papers.update(paper.id, { name: 'From A' });
    await b.papers.update(paper.id, { title: 'From B' });
    await b.items.remove(doomed.id);
    await send(b, a);
    await send(a, b, first.seq);
    expect(await a.papers.get(paper.id)).toMatchObject({ name: 'From A', title: 'From B' });
    expect((await a.log.snapshot()).tables).toEqual((await b.log.snapshot()).tables);
    expect(await a.items.list()).toEqual([]);
  });

  it('does not log what came from elsewhere, and repeats are harmless', async () => {
    const [a, b] = [await device(), await device()];
    await a.papers.create({ name: 'One' });
    expect((await send(a, b)).result.applied).toBe(1);
    expect((await send(a, b)).result.applied).toBe(0);
    expect(await b.log.since(0)).toEqual([]);
  });

  it('makes later edits win over a device whose clock is far ahead', async () => {
    const a = await device({ now: () => Date.UTC(2031, 0) });
    const b = await device({ now: () => Date.UTC(2027, 0) });
    const { id } = await a.papers.create({ name: 'Future' });
    await send(a, b);
    await b.papers.update(id, { name: 'Fixed' });
    await send(b, a);
    expect((await a.papers.get(id))!.name).toBe('Fixed');
  });

  it('keeps both versions of a note edited at once, as one identical copy everywhere', async () => {
    const [a, b, c] = [await device(), await device(), await device()];
    const { id } = await a.notes.create({ title: 'Recursion', body: 'base' });
    await send(a, b);
    await a.notes.update(id, { body: 'from a, draft' });
    await a.notes.update(id, { body: 'from a' });
    await b.notes.update(id, { body: 'from b' });
    const toB = await send(a, b);
    const toA = await send(b, a);
    expect(toB.result.conflicts).toHaveLength(1);
    expect(toA.result.conflicts).toHaveLength(1);
    await send(a, b);
    await send(a, c);
    await send(b, c);
    for (const db of [a, b, c]) {
      const notes = await db.notes.list();
      expect(notes.map((n) => n.body).sort()).toEqual(['from a', 'from b']);
      expect(await db.notes.list({ where: { conflictOf: id } })).toHaveLength(1);
    }
    expect((await a.log.snapshot()).tables.notes).toEqual((await b.log.snapshot()).tables.notes);
    expect((await a.log.snapshot()).tables.notes).toEqual((await c.log.snapshot()).tables.notes);

    // Clearing up the copy on one device is not undone by another device that notices the conflict later.
    const copy = (await a.notes.list({ where: { conflictOf: id } }))[0]!;
    await a.notes.remove(copy.id);
    await send(a, b);
    await send(b, a);
    expect(await a.notes.list()).toHaveLength(1);
    expect(await b.notes.list()).toHaveLength(1);
  });

  it('does not make copies when devices take turns', async () => {
    const [a, b] = [await device(), await device()];
    const { id } = await a.notes.create({ body: '1' });
    await send(a, b);
    await b.notes.update(id, { body: '2' });
    await send(b, a);
    await a.notes.update(id, { body: '3' });
    await send(a, b);
    expect((await b.notes.list()).map((n) => n.body)).toEqual(['3']);
  });

  it('waits to show a record until the part that created it arrives', async () => {
    const [a, b] = [await device(), await device()];
    const { id } = await a.papers.create({ name: 'One' });
    await a.papers.update(id, { title: 'Late' });
    const [create, update] = (await a.log.since(0)) as Change[] as [Change, Change];
    await b.applyChanges([update]);
    expect(await b.papers.list()).toEqual([]);
    expect(await b.papers.get(id)).toBeUndefined();
    await b.applyChanges([create]);
    expect(await b.papers.get(id)).toMatchObject({ name: 'One', title: 'Late' });
  });

  it('can create a record that has only half arrived', async () => {
    const [a, b] = [await device(), await device()];
    const { id } = await a.papers.create({ name: 'One' });
    const [created] = await a.log.since(0);
    await a.papers.update(id, { name: 'Two' });
    await b.applyChanges((await a.log.since(created!.seq)));
    expect(await b.papers.get(id)).toBeUndefined();
    const made = await b.papers.create({ id, name: 'Mine' });
    expect(made.createdAt).toBeTruthy();
    await b.applyChanges(await a.log.since(0));
    await a.applyChanges(await b.log.since(0));
    expect((await a.papers.get(id))!.name).toBe('Mine');
    expect((await b.papers.get(id))!.name).toBe('Mine');
  });

  it('becomes a new device when told it is a copy, keeping what both copies share', async () => {
    const [a, other] = [await device(), await device()];
    const { id } = await a.notes.create({ title: 'Shared', body: 'first' });
    const split = (await a.log.since(0)).at(-1)!.at;
    await a.notes.update(id, { body: 'after the copy was made' });
    const old = a.deviceId;
    const fresh = await a.log.changeDevice(split);
    expect(a.deviceId).toBe(fresh);
    expect(fresh).not.toBe(old);
    const changes = await a.log.since(0);
    expect(changes.filter((c) => c.at <= split).every((c) => c.at.endsWith(old))).toBe(true);
    expect(changes.filter((c) => c.fields.body === 'after the copy was made').every((c) => c.at.endsWith(fresh))).toBe(true);
    await other.applyChanges(changes);
    expect((await other.notes.get(id))!.body).toBe('after the copy was made');
    await a.notes.update(id, { title: 'Later' });
    expect((await a.log.since(0)).at(-1)!.at.endsWith(fresh)).toBe(true);
  });

  it('reports changes for tables it does not know instead of failing', async () => {
    const db = await device();
    const result = await db.applyChanges([
      { table: 'holograms' as never, recordId: 'x', at: '000000001-0000-a', fields: { a: 1 }, schema: 99 },
    ]);
    expect(result).toEqual({ applied: 0, conflicts: [], unknown: 1 });
  });

  it('catches up from a snapshot plus the log after it, once the log is trimmed', async () => {
    const [a, b] = [await device(), await device()];
    await a.papers.create({ name: 'One' });
    const snapshot = JSON.parse(JSON.stringify(await a.log.snapshot()));
    await a.log.trim(snapshot.seq);
    expect(await a.log.since(0)).toEqual([]);
    expect((await a.log.snapshot()).seq).toBe(snapshot.seq);
    await a.papers.create({ name: 'Two' });
    const mine = await b.papers.create({ name: 'Mine' });
    await b.applySnapshot(snapshot);
    await b.applyChanges(await a.log.since(snapshot.seq));
    expect((await b.papers.list()).map((p) => p.name).sort()).toEqual(['Mine', 'One', 'Two']);
    expect(await b.papers.get(mine.id)).toBeDefined();
  });
});

describe('live queries', () => {
  it('runs again only when a table it read changes, including from another tab', async () => {
    const name = `test-${newId()}`;
    const [db, otherTab] = [await openDatabase({ name }), await openDatabase({ name })];
    const seen = vi.fn();
    const stop = watch(db, async (r) => (await r.papers.list()).map((p) => p.name).sort(), seen);
    await vi.waitFor(() => expect(seen).toHaveBeenLastCalledWith([]));
    await db.tasks.create({ title: 'unrelated' });
    await db.papers.create({ name: 'A' });
    await vi.waitFor(() => expect(seen).toHaveBeenLastCalledWith(['A']));
    expect(seen).toHaveBeenCalledTimes(2);
    await otherTab.papers.create({ name: 'B' });
    await vi.waitFor(() => expect(seen).toHaveBeenLastCalledWith(['A', 'B']));
    stop();
    const calls = seen.mock.calls.length;
    await db.papers.create({ name: 'C' });
    await new Promise((r) => setTimeout(r, 20));
    expect(seen).toHaveBeenCalledTimes(calls);
  });

  it('passes errors on', async () => {
    const db = await device();
    const failed = vi.fn();
    watch(db, () => Promise.reject(new Error('no')), () => undefined, failed);
    await vi.waitFor(() => expect(failed).toHaveBeenCalledOnce());
  });
});

describe('device-only storage', () => {
  it('is kept apart by area and never logged', async () => {
    const db = await device();
    await db.local.set('sync', 'cursor', 4);
    await db.local.set('sync', 'other', { a: 1 });
    await db.local.set('synced', 'cursor', 9);
    expect(await db.local.get('sync', 'cursor')).toBe(4);
    expect(await db.local.entries('sync')).toEqual([['cursor', 4], ['other', { a: 1 }]]);
    await db.local.clear('sync');
    expect(await db.local.entries('sync')).toEqual([]);
    expect(await db.local.get('synced', 'cursor')).toBe(9);
    expect(await db.log.since(0)).toEqual([]);
  });
});

it('writes several local entries at once, and an undefined value removes one', async () => {
  const db = await device();
  await db.local.setMany([['a', 'x', 1], ['a', 'y', 2]]);
  expect(await db.local.getMany('a', ['x', 'missing', 'y'])).toEqual([1, undefined, 2]);
  await db.local.setMany([['a', 'x', undefined], ['a', 'y', 3]]);
  expect(await db.local.getMany('a', ['x', 'y'])).toEqual([undefined, 3]);
});
