import 'fake-indexeddb/auto';
import type { FoundAssessment } from '@uninote/ai';
import { addPaper, type Database, newId, openDatabase } from '@uninote/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { alreadySaved, rowOf, saveOutline, weightOf } from './outline';
import { putUnder } from './photos';
import { paperNameFrom } from './start';

const found = (title: string, more: Partial<FoundAssessment> = {}): FoundAssessment => ({
  title, kind: 'assignment', weight: 20, date: '2027-03-12', time: '17:00', week: null, itemId: 'outline', page: 2, quote: title, check: {}, ...more,
});

describe('saving an outline', () => {
  let db: Database;
  let paperId: string;
  beforeEach(async () => {
    db = await openDatabase({ name: `t-${newId()}` });
    paperId = (await db.write((tx) => addPaper(tx, { name: 'COMPX101' }))).id;
  });
  const save = (rows: ReturnType<typeof rowOf>[]) => saveOutline(db, { paperId, itemId: 'outline', rows });

  it('makes a task and an assessment that belong together', async () => {
    const { added, updated } = await save([rowOf(found('Essay')), { ...rowOf(found('Left out')), include: false }]);
    expect([added, updated]).toEqual([1, 0]);
    const [task] = await db.tasks.list();
    expect(task).toMatchObject({ paperId, title: 'Essay', kind: 'assignment', dueDate: '2027-03-12', dueTime: '17:00', source: 'outline', externalId: 'outline:outline:essay', doneAt: null });
    expect(await db.assessments.list()).toMatchObject([{ paperId, title: 'Essay', weight: 20, score: null, taskId: task!.id }]);
  });
  it('gives marks for turning up no task', async () => {
    await save([rowOf(found('Participation', { kind: 'other', date: null, weight: 5 }))]);
    expect(await db.tasks.list()).toEqual([]);
    expect(await db.assessments.list()).toMatchObject([{ title: 'Participation', weight: 5, taskId: null }]);
  });
  it('updates instead of repeating, even after a rename, and leaves marks alone', async () => {
    await save([{ ...rowOf(found('Essay')), title: 'Essay on osmosis' }]);
    const [task, assessment] = [(await db.tasks.list())[0]!, (await db.assessments.list())[0]!];
    await db.tasks.update(task.id, { doneAt: 5, details: 'mine' });
    await db.assessments.update(assessment.id, { score: 88 });
    const again = rowOf(found('Essay', { date: '2027-03-19', weight: 25 }));
    expect(await alreadySaved(db, paperId, 'outline', [again, rowOf(found('Test'))])).toEqual(new Set([again.key]));
    const { updated, undo } = await save([again]);
    expect(updated).toBe(1);
    expect(await db.tasks.list()).toMatchObject([{ dueDate: '2027-03-19', doneAt: 5, details: 'mine' }]);
    expect(await db.assessments.list()).toMatchObject([{ weight: 25, score: 88 }]);
    await undo();
    expect(await db.tasks.list()).toMatchObject([{ title: 'Essay on osmosis', dueDate: '2027-03-12', doneAt: 5 }]);
    expect(await db.assessments.list()).toMatchObject([{ weight: 20, score: 88 }]);
  });
  it('does not empty a date the outline leaves out, or take over something from another paper', async () => {
    const own = await db.tasks.create({ paperId, title: 'essay', kind: 'assignment', dueDate: '2027-05-01' });
    await db.tasks.create({ paperId: 'other', title: 'Essay', kind: 'assignment' });
    await save([rowOf(found('Essay', { date: null, weight: null }))]);
    expect(await db.tasks.get(own.id)).toMatchObject({ title: 'Essay', dueDate: '2027-05-01' });
    expect(await db.tasks.list()).toHaveLength(2);
  });
  it('keeps two of the same name apart', async () => {
    const rows = [rowOf(found('Quiz', { date: '2027-03-01' })), rowOf(found('Quiz', { date: '2027-04-01' }))];
    await save(rows);
    await save(rows);
    expect((await db.tasks.list()).map((t) => t.dueDate).sort()).toEqual(['2027-03-01', '2027-04-01']);
  });
  it('reads weights as people type them', () => {
    expect(['15', '12,5 %', '', 'a lot', '120', '-1'].map(weightOf)).toEqual([15, 12.5, null, undefined, undefined, undefined]);
  });
});

describe('words under photos', () => {
  const body = '![Page 1](uninote:files/a)\n\n![Page 2](uninote:files/b)';
  it('puts them under the right one, and says once where they came from', () => {
    const one = putUnder(body, 'b', 'Second');
    const both = putUnder(one, 'a', 'First');
    expect(both.match(/Typed from photos/g)).toHaveLength(1);
    expect(both.indexOf('files/a')).toBeLessThan(both.indexOf('First'));
    expect(both.indexOf('First')).toBeLessThan(both.indexOf('files/b'));
    expect(both.indexOf('files/b')).toBeLessThan(both.indexOf('Second'));
  });
  it('loses nothing when the picture is gone', () => expect(putUnder('Mine', 'x', 'Words')).toContain('Mine\n\nWords'));
});

it.each([['COMPX101 Outline 2027.pdf', 'COMPX101'], ['stats-111_course_outline.pdf', 'STATS111'], ['Philosophy paper outline.docx', 'Philosophy'], ['outline.pdf', 'outline']])(
  'names a paper from %s', (name, paper) => expect(paperNameFrom({ name, type: '' })).toBe(paper));
