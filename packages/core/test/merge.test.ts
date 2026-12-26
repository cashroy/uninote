import { describe, expect, it } from 'vitest';
import { type Change, dropSupersededText, formatHlc, mergeChange, mergeRecord, type StoredRecord } from '../src/index';

const at = (ms: number, deviceId = 'a') => formatHlc({ ms, counter: 0, deviceId });
const change = (ms: number, dev: string, fields: Record<string, unknown>, extra: Partial<Change> = {}): Change => ({
  table: 'papers', recordId: 'p', at: at(ms, dev), fields, schema: 1, ...extra,
});
const apply = (changes: Change[]) =>
  changes.reduce<StoredRecord | undefined>((record, c) => mergeChange(record, c).record, undefined)!;

function permutations<T>(list: T[]): T[][] {
  return list.length < 2 ? [list] : list.flatMap((x, i) => permutations(list.toSpliced(i, 1)).map((rest) => [x, ...rest]));
}

describe('the same write, described twice', () => {
  it('ends up knowing everything either side had seen', () => {
    const body = (seen: Record<string, string>) =>
      change(5, 'a', { body: 'text' }, { table: 'notes', seen: { body: { a: at(5, 'a'), ...seen } } });
    const [x, y] = [body({ b: at(2, 'b') }), body({ c: at(3, 'c') })];
    const [one, two] = [apply([x, y]), apply([y, x])];
    expect(one._v).toEqual({ body: { a: at(5, 'a'), b: at(2, 'b'), c: at(3, 'c') } });
    expect(two).toEqual(one);
    expect(mergeChange(one, x).changed).toBe(false);
  });
});

describe('merging fields', () => {
  it('ends the same whatever order changes arrive in', () => {
    const changes = [
      change(1, 'a', { name: 'One', colour: 'blue', deletedAt: null }),
      change(2, 'b', { name: 'Two' }),
      change(3, 'a', { colour: 'plum' }),
      change(3, 'b', { colour: 'teal' }),
      change(4, 'c', { deletedAt: at(4, 'c') }),
    ];
    const expected = apply(changes);
    expect(expected).toMatchObject({ name: 'Two', colour: 'teal', deletedAt: at(4, 'c'), updatedAt: at(4, 'c'), deviceId: 'c' });
    for (const order of permutations(changes)) expect(apply(order)).toEqual(expected);
  });

  it('keeps edits to different fields made at the same time', () => {
    expect(apply([change(1, 'a', { name: 'One', title: '' }), change(2, 'a', { name: 'Two' }), change(2, 'b', { title: 'Long' })]))
      .toMatchObject({ name: 'Two', title: 'Long' });
  });

  it('does nothing the second time', () => {
    const c = change(1, 'a', { name: 'One' });
    const first = mergeChange(undefined, c);
    const second = mergeChange(first.record, c);
    expect(second.changed).toBe(false);
    expect(second.record).toBe(first.record);
  });

  it('keeps fields it does not know, from a newer version', () => {
    expect(apply([change(1, 'a', { name: 'One', futureField: { x: 1 } }), change(2, 'b', { name: 'Two' })]).futureField).toEqual({ x: 1 });
  });

  it('ignores fields that would damage the record', () => {
    const { record } = mergeChange(undefined, change(1, 'a', JSON.parse('{"id":"evil","_s":{},"__proto__":{"x":1},"name":"ok"}')));
    expect(record.id).toBe('p');
    expect(Object.keys(record._s)).toEqual(['name']);
    expect(({} as { x?: number }).x).toBeUndefined();
  });

  it('merging whole records gives the same answer as merging the changes', () => {
    const a = [change(1, 'a', { name: 'One', title: 'x' }), change(5, 'a', { title: 'y' })];
    const b = [change(3, 'b', { name: 'Two' })];
    expect(mergeRecord('papers', apply(a), apply(b)).record).toEqual(apply([...a, ...b]));
  });
});

describe('note text', () => {
  const note = (ms: number, dev: string, body: string, seen: Record<string, string>) =>
    change(ms, dev, { body }, { table: 'notes', recordId: 'n', seen: { body: { ...seen, [dev]: at(ms, dev) } } });
  const base = note(1, 'a', 'base', {});

  it('is not a conflict when the edit was built on what is here', () => {
    const local = mergeChange(undefined, base).record;
    const { record, conflicts } = mergeChange(local, note(2, 'b', 'better', { a: at(1, 'a') }));
    expect(record.body).toBe('better');
    expect(conflicts).toEqual([]);
  });

  it('is not a conflict when an old edit arrives late', () => {
    const later = note(2, 'b', 'better', { a: at(1, 'a') });
    expect(mergeChange(mergeChange(undefined, later).record, base).conflicts).toEqual([]);
  });

  it('returns the losing text on both sides', () => {
    const mine = note(3, 'a', 'from a', { a: at(1, 'a') });
    const theirs = note(2, 'b', 'from b', { a: at(1, 'a') });
    const start = mergeChange(undefined, base).record;
    const onA = mergeChange(mergeChange(start, mine).record, theirs);
    const onB = mergeChange(mergeChange(start, theirs).record, mine);
    expect(onA.record.body).toBe('from a');
    expect(onB.record.body).toBe('from a');
    expect(onA.conflicts).toEqual([{ table: 'notes', recordId: 'n', field: 'body', at: at(2, 'b'), value: 'from b' }]);
    expect(onB.conflicts).toEqual(onA.conflicts);
  });

  it('does not make a copy when both wrote the same thing', () => {
    const start = mergeChange(undefined, base).record;
    const one = mergeChange(start, note(2, 'a', 'same', { a: at(1, 'a') })).record;
    expect(mergeChange(one, note(3, 'b', 'same', { a: at(1, 'a') })).conflicts).toEqual([]);
  });

  it('still notices when the losing device keeps typing without seeing the winner', () => {
    const start = mergeChange(undefined, base).record;
    const lost = mergeChange(mergeChange(start, note(3, 'b', 'b', { a: at(1, 'a') })).record, note(2, 'a', 'a1', { a: at(1, 'a') })).record;
    const { record, conflicts } = mergeChange(lost, note(4, 'a', 'a2', { a: at(2, 'a') }));
    expect(record.body).toBe('a2');
    expect(conflicts.map((c) => c.value)).toEqual(['b']);
  });

  it('skips drafts that a later save replaced', () => {
    const drafts = [base, note(2, 'a', 'draft', { a: at(1, 'a') }), note(3, 'a', 'final', { a: at(2, 'a') })];
    expect(dropSupersededText(drafts).map((c) => c.fields.body)).toEqual([undefined, undefined, 'final']);
    const separate = [note(2, 'a', 'x', { a: at(1, 'a') }), note(3, 'b', 'y', { a: at(1, 'a') })];
    expect(dropSupersededText(separate).map((c) => c.fields.body)).toEqual(['x', 'y']);
  });
});
