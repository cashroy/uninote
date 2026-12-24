import 'fake-indexeddb/auto';
import { type Database, newId, openDatabase } from '@uninote/core';
import { describe, expect, it } from 'vitest';
import { clockFace, elapsed, FocusService, left, type Timer } from './timer';

const MIN = 60_000;
const timer: Timer = { id: 'x', kind: 'focus', minutes: 25, startedAt: 1000 * MIN, pausedAt: null, pausedFor: 0, paperId: null, taskId: null };

describe('focus sums', () => {
  it('works from the clock, so hours of sleep never count as more than the session', () => {
    expect(left(timer, 1010 * MIN)).toBe(15 * MIN);
    expect(left(timer, 1600 * MIN)).toBe(0);
    expect(elapsed(timer, 1600 * MIN)).toBe(25 * MIN);
  });
  it('stands still while paused, and copes with a clock that was moved back', () => {
    expect(left({ ...timer, pausedAt: 1005 * MIN }, 1600 * MIN)).toBe(20 * MIN);
    expect(left({ ...timer, pausedFor: 10 * MIN }, 1015 * MIN)).toBe(20 * MIN);
    expect(left(timer, 900 * MIN)).toBe(25 * MIN);
  });
  it('writes the time left', () => {
    expect([25 * MIN, 25 * MIN - 1, 59_999, 1, 0, 90 * MIN].map(clockFace)).toEqual(['25:00', '25:00', '1:00', '0:01', '0:00', '1:30:00']);
  });
});

describe('focus sessions', () => {
  let now = 5_000 * MIN;
  const open = async () => openDatabase({ name: `focus-${newId()}` });
  const service = async (db: Database) => {
    const s = new FocusService(db, () => now);
    while (s.get().timer === undefined) await new Promise((r) => setTimeout(r, 1));
    return s;
  };
  it('is still right after the app was closed and opened again', async () => {
    const db = await open();
    await (await service(db)).start({ minutes: 25, paperId: null, taskId: null });
    now += 10 * MIN;
    const again = await service(db);
    expect(left(again.get().timer!, now)).toBe(15 * MIN);
  });
  it('is saved once, at its planned length, when it ended while asleep', async () => {
    const db = await open();
    const [a, b] = [await service(db), await service(db)];
    await a.start({ minutes: 25, paperId: 'p', taskId: 't' });
    await expect.poll(() => b.get().timer?.minutes).toBe(25);
    now += 8 * 60 * MIN;
    await Promise.all([a.check(), b.check()]);
    expect(await db.focusSessions.list()).toMatchObject([{ minutes: 25, paperId: 'p', taskId: 't' }]);
    expect(await db.local.get('focus', 'running')).toBeUndefined();
    expect(a.get().finished).toMatchObject({ minutes: 25 });
  });
  it('keeps whole minutes when stopped early, and nothing under a minute', async () => {
    const db = await open();
    const s = await service(db);
    await s.start({ minutes: 50, paperId: null, taskId: null });
    now += 5 * MIN;
    await s.pause();
    now += 60 * MIN;
    await s.resume();
    now += 7.5 * MIN;
    expect(await s.stop()).toBe(12);
    await s.start({ minutes: 50, paperId: null, taskId: null });
    now += 0.5 * MIN;
    expect(await s.stop()).toBe(0);
    await s.start({ minutes: 5, paperId: null, taskId: null, kind: 'break' });
    now += 6 * MIN;
    await s.check();
    expect((await db.focusSessions.list()).map((f) => f.minutes)).toEqual([12]);
  });
});
