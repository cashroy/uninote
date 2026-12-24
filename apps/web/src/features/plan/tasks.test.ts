import 'fake-indexeddb/auto';
import { type Database, dueInstant, newId, openDatabase, type Repeat, type Task } from '@uninote/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { addTask, changeTask, finishTask, groupPlan, isLate, removeTask, reopenTask, skipTask, suggest } from './tasks';

const NZ = 'Pacific/Auckland';
const weekly: Repeat = { every: 'week', interval: 1, days: [], monthDay: null, until: null };
let db: Database;
let paperId: string;
beforeEach(async () => {
  db = await openDatabase({ name: `tasks-${newId()}` });
  paperId = (await db.papers.create({ name: 'COMPX103' })).id;
});
const titles = async () => (await db.tasks.list()).map((t) => `${t.title} ${t.dueDate}${t.doneAt ? ' done' : ''}`).sort();

describe('things that repeat', () => {
  const quiz = { title: 'Quiz', dueDate: '2027-03-05', repeat: weekly };
  it('make the next one when ticked, and take it back with the tick', async () => {
    const task = await addTask(db, quiz, null, null);
    const { next } = await finishTask(db, task.id, '2027-03-04');
    expect(await titles()).toEqual(['Quiz 2027-03-05 done', 'Quiz 2027-03-12']);
    await finishTask(db, next!.id, '2027-03-12');
    expect(await titles()).toEqual(['Quiz 2027-03-05 done', 'Quiz 2027-03-12 done', 'Quiz 2027-03-19']);
    await reopenTask(db, next!.id);
    expect(await titles()).toEqual(['Quiz 2027-03-05 done', 'Quiz 2027-03-12']);
    await finishTask(db, next!.id, '2027-03-12');
    expect(await titles()).toHaveLength(3);
  });
  it('make one next, not two, when ticked twice', async () => {
    const task = await addTask(db, quiz, null, null);
    await finishTask(db, task.id, '2027-03-05');
    await finishTask(db, task.id, '2027-03-05');
    expect(await titles()).toHaveLength(2);
  });
  it('keep a next one that was changed, and stop at the end', async () => {
    const task = await addTask(db, quiz, null, null);
    const { next } = await finishTask(db, task.id, '2027-03-05');
    await changeTask(db, next!.id, { details: 'Chapter 4' }, undefined, null);
    await reopenTask(db, task.id);
    expect(await titles()).toHaveLength(2);
    const last = await addTask(db, { ...quiz, title: 'Last', repeat: { ...weekly, until: '2027-03-06' } }, null, null);
    expect((await finishTask(db, last.id, '2027-03-05')).next).toBeNull();
  });
  it('can be skipped', async () => {
    const task = await addTask(db, quiz, null, null);
    expect(await skipTask(db, task, '2027-03-04')).toBe('2027-03-12');
    expect(await titles()).toEqual(['Quiz 2027-03-12']);
  });
});

describe('weights', () => {
  const grades = async () => (await db.assessments.list()).map((a) => [a.title, a.weight, a.score]);
  it('are the same line in the grades of the paper', async () => {
    const task = await addTask(db, { title: 'Test 2', paperId, dueDate: '2027-03-19' }, 20, null);
    expect(await grades()).toEqual([['Test 2', 20, null]]);
    await changeTask(db, task.id, { title: 'Test two' }, 25, null);
    expect(await grades()).toEqual([['Test two', 25, null]]);
    const undo = await removeTask(db, task.id);
    expect(await grades()).toEqual([]);
    await undo();
    expect(await grades()).toEqual([['Test two', 25, null]]);
  });
  it('never take a mark away with them', async () => {
    const task = await addTask(db, { title: 'Test 2', paperId }, 20, null);
    await db.assessments.update((await db.assessments.list())[0]!.id, { score: 80 });
    await changeTask(db, task.id, {}, null, null);
    await removeTask(db, task.id);
    expect(await grades()).toEqual([['Test 2', 20, 80]]);
  });
});

describe('the list', () => {
  const now = dueInstant('2027-03-10', '12:00', NZ);
  const task = (id: string, dueDate: string | null, dueTime: string | null = null, more: Partial<Task> = {}) =>
    ({ id, title: id, kind: 'assignment', dueDate, dueTime, doneAt: null, createdAt: 0, ...more }) as Task;
  it('is late after the time, or after the whole day when there is none', () => {
    expect(isLate(task('a', '2027-03-10', '11:59'), now, NZ)).toBe(true);
    expect(isLate(task('a', '2027-03-10', '12:01'), now, NZ)).toBe(false);
    expect(isLate(task('a', '2027-03-10'), now, NZ)).toBe(false);
    expect(isLate(task('a', '2027-03-09'), now, NZ)).toBe(true);
  });
  it('sorts by when it needs attention', () => {
    const list = [task('someday', null), task('soon', '2027-03-15'), task('tonight', '2027-03-10', '23:59'), task('noon', '2027-03-10', '12:30'), task('old', '2027-03-01'), task('far', '2027-06-01')];
    expect(groupPlan(list, [], now, '2027-03-10', NZ).map((g) => [g.id, ...g.entries.map((e) => (e.type === 'task' ? e.task.id : ''))]))
      .toEqual([['late', 'old'], ['today', 'noon', 'tonight'], ['week', 'soon'], ['later', 'far'], ['someday', 'someday']]);
  });
  it('suggests late work, then what is heavy and close', () => {
    const weights: Record<string, number> = { essay: 40, quiz: 2, exam: 50 };
    const pick = (...list: Task[]) => suggest(list, (id) => weights[id] ?? null, now, NZ)?.id ?? null;
    const [essay, quiz, exam] = [task('essay', '2027-03-14'), task('quiz', '2027-03-13'), task('exam', '2027-06-20')];
    expect(pick(quiz, essay, exam)).toBe('essay');
    expect(pick(quiz, exam)).toBe('quiz');
    expect(pick(essay, task('late', '2027-03-08', null, { kind: 'todo' }))).toBe('late');
    expect(pick(task('x', '2027-03-11', null, { doneAt: 1 }))).toBeNull();
  });
});
