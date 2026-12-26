import { describe, expect, it } from 'vitest';
import {
  addDays, addPaper, archivePaper, currentTerm, daysBetween, deletePaper, formatDate, formatRelativeDate, groupByWeek,
  isDateString, type Item, listArchivedPapers, listPapers, localDate, readSettings, reorderPapers, startOfWeek, termMoment,
  termStartFrom, unarchivePaper, undoDelete, weekday, weekStart, writeSettings,
} from '../src/index';
import { seedDemo } from '../src/demo';
import { device } from './helpers';

describe('dates', () => {
  it('counts days across months and leap years', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(daysBetween('2027-12-31', '2028-01-01')).toBe(1);
    expect(localDate(new Date(2027, 0, 5, 23, 59))).toBe('2027-01-05');
    expect(isDateString('2027-02-30')).toBe(false);
  });

  it('starts weeks on Monday', () => {
    expect(startOfWeek('2027-03-07')).toBe('2027-03-01');
    expect(startOfWeek('2027-03-01')).toBe('2027-03-01');
    expect([weekday('2027-03-01'), weekday('2027-03-07')]).toEqual([1, 7]);
  });

  const term = {
    startDate: '2027-03-03', weekCount: 12, archivedAt: null,
    breaks: [{ label: 'Mid-term break', startDate: '2027-04-05', weeks: 2 }],
  };

  it('finds the teaching week, skipping breaks', () => {
    expect(termMoment(term, '2027-02-28')).toEqual({ state: 'before', week: null });
    expect(termMoment(term, '2027-03-01')).toEqual({ state: 'teaching', week: 1 });
    expect(termMoment(term, '2027-04-04')).toEqual({ state: 'teaching', week: 5 });
    expect(termMoment(term, '2027-04-18')).toEqual({ state: 'break', week: null, label: 'Mid-term break' });
    expect(termMoment(term, '2027-04-19')).toEqual({ state: 'teaching', week: 6 });
    expect(termMoment(term, '2027-06-06')).toEqual({ state: 'teaching', week: 12 });
    expect(termMoment(term, '2027-06-07')).toEqual({ state: 'after', week: null });
    expect(weekStart(term, 6)).toBe('2027-04-19');
    expect(weekStart(term, 13)).toBeNull();
  });

  it('works back to week 1 from "this is week 6"', () => {
    const startDate = termStartFrom('2027-03-31', 6);
    expect(termMoment({ startDate, weekCount: 12, breaks: [] }, '2027-03-31').week).toBe(6);
  });

  it('picks the term that is running, else the last one, else the next', () => {
    const old = { ...term, startDate: '2026-07-01' };
    const later = { ...term, startDate: '2027-07-05' };
    expect(currentTerm([old, later, term], '2027-03-10')).toBe(term);
    expect(currentTerm([old, later], '2027-03-10')).toBe(old);
    expect(currentTerm([later], '2027-03-10')).toBe(later);
    expect(currentTerm([{ ...term, archivedAt: 1 }], '2027-03-10')).toBeNull();
  });

  it('writes dates the way the student chose', () => {
    const on = '2027-03-05';
    const opts = { weekday: true };
    expect(formatDate(on, { format: 'dmy', locale: 'en' }, opts)).toBe('Fri 5 Mar');
    expect(formatDate(on, { format: 'mdy', locale: 'en' }, { ...opts, year: true })).toBe('Fri, Mar 5, 2027');
    expect(formatDate(on, { format: 'ymd', locale: 'en' }, opts)).toBe('Fri 2027-03-05');
    const relative = (d: string) => formatRelativeDate(d, on, { format: 'dmy', locale: 'en' });
    expect(['2027-03-05', '2027-03-06', '2027-03-04', '2027-03-08', '2027-03-12', '2028-01-01'].map(relative)).toEqual([
      'Today', 'Tomorrow', 'Yesterday', 'Monday', 'Fri 12 Mar', 'Sat 1 Jan 2028',
    ]);
  });
});

describe('papers', () => {
  it('adds in order with different colours, and reorders', async () => {
    const db = await device();
    const [a, b, c] = await db.write(async (tx) => [
      await addPaper(tx, { name: ' A ' }), await addPaper(tx, { name: 'B' }), await addPaper(tx, { name: 'C' }),
    ] as const);
    expect(a.name).toBe('A');
    expect(new Set([a.colour, b.colour, c.colour]).size).toBe(3);
    await reorderPapers(db, [c.id, a.id]);
    expect((await listPapers(db)).map((p) => p.name)).toEqual(['C', 'A', 'B']);
    await expect(db.write((tx) => addPaper(tx, { name: '  ' }))).rejects.toThrow();
  });

  it('archives and brings back', async () => {
    const db = await device();
    const paper = await db.write((tx) => addPaper(tx, { name: 'A' }));
    await db.write((tx) => addPaper(tx, { name: 'B' }));
    await archivePaper(db, paper.id);
    expect((await listPapers(db)).map((p) => p.name)).toEqual(['B']);
    expect(await listArchivedPapers(db)).toHaveLength(1);
    await unarchivePaper(db, paper.id);
    expect((await listPapers(db)).map((p) => p.name)).toEqual(['B', 'A']);
  });

  it('deletes everything inside, and undo brings back exactly that', async () => {
    const db = await device();
    await seedDemo(db, '2027-03-31');
    const paper = (await listPapers(db))[0]!;
    const deck = await db.decks.create({ paperId: paper.id, title: 'Deck' });
    await db.cards.create({ deckId: deck.id, front: 'f', back: 'b' });
    const [first] = await db.items.list({ where: { paperId: paper.id } });
    await db.items.remove(first!.id);
    const count = async () => Promise.all([db.items.list(), db.tasks.list(), db.cards.list(), db.notes.list()].map(async (l) => (await l).length));
    const before = await count();
    const receipt = await deletePaper(db, paper.id);
    expect(await db.items.list({ where: { paperId: paper.id } })).toEqual([]);
    expect(await db.cards.list()).toEqual([]);
    await undoDelete(db, receipt);
    expect(await count()).toEqual(before);
    expect(await db.items.get(first!.id)).toBeUndefined();
  });

  it('groups by week with this week first', () => {
    const items = [[5, 'a'], [6, 'b'], [null, 'c'], [2, 'd'], [6, 'e']].map(
      ([week, id], i) => ({ week, id, position: i, createdAt: 0 }) as Item,
    );
    const shape = (current: number | null) => groupByWeek(items, current).map((s) => [s.week, s.items.map((i) => i.id).join('')]);
    expect(shape(5)).toEqual([[5, 'a'], [6, 'be'], [2, 'd'], [null, 'c']]);
    expect(shape(7)).toEqual([[7, ''], [6, 'be'], [5, 'a'], [2, 'd'], [null, 'c']]);
    expect(shape(null)[0]).toEqual([6, 'be']);
  });
});

describe('settings', () => {
  it('uses defaults, stores only choices, and ignores nonsense', async () => {
    const db = await device();
    expect((await readSettings(db)).paperWord).toBe('paper');
    await writeSettings(db, { paperWord: 'module' });
    await writeSettings(db, { theme: 'dark' });
    await db.settings.create({ id: 'welcomed', value: 'yes' });
    expect(await readSettings(db)).toEqual({ theme: 'dark', dateFormat: 'auto', paperWord: 'module', welcomed: false, timeZone: '', gradeScale: [], newCardsPerDay: 20 });
  });
});

describe('demo data', () => {
  it('fills an empty library once', async () => {
    const db = await device();
    expect(await seedDemo(db, '2027-03-31')).toBe(true);
    expect(await seedDemo(db, '2027-03-31')).toBe(false);
    expect(await listPapers(db)).toHaveLength(4);
    const term = currentTerm(await db.terms.list(), '2027-03-31')!;
    expect(termMoment(term, '2027-03-31').week).toBe(6);
  });
});
