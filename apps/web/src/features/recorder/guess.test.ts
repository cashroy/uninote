import 'fake-indexeddb/auto';
import { newId, openDatabase } from '@uninote/core';
import { expect, it } from 'vitest';
import { guessPlace, noteKind } from './guess';

it('takes the type of the class that is on', async () => {
  const db = await openDatabase({ name: `t-${newId()}` });
  // A Wednesday in week 2, at noon where the test runs.
  const now = new Date(2027, 2, 10, 12).getTime();
  const term = await db.terms.create({ name: 'A', startDate: '2027-03-01', endDate: '2027-06-25' } as never);
  const [paper, other] = [await db.papers.create({ name: 'A', termId: term.id }), await db.papers.create({ name: 'B', termId: term.id })];
  await db.classes.create({ paperId: paper.id, termId: term.id, kind: 'tutorial', weekday: 3, startTime: '11:30', endTime: '13:00' });

  expect(await guessPlace(db, paper.id, now)).toMatchObject({ paperId: paper.id, kind: 'tutorial', week: 2 });
  expect(await guessPlace(db, other.id, now)).toMatchObject({ paperId: other.id, kind: 'lecture' });
  expect(await noteKind(db, paper.id, now)).toBe('tutorial');
  expect(await noteKind(db, other.id, now)).toBe('note');
  expect(await noteKind(db, paper.id, now + 5 * 3_600_000)).toBe('note');
});
