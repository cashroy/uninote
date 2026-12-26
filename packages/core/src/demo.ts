import { addDays, localDate, termStartFrom } from './dates';
import type { Database } from './db';
import { addPaper } from './papers';
import type { ItemKind, ItemType, PaperColour } from './schema';

/** Invented data for development. Nothing here comes from a real student or a real course. */

type DemoItem = [week: number | null, type: ItemType, kind: ItemKind, title: string];

const PAPERS: { name: string; title: string; colour: PaperColour; items: DemoItem[] }[] = [
  {
    name: 'COMPX101',
    title: 'Introduction to Programming',
    colour: 'blue',
    items: [
      [6, 'file', 'slides', 'Lecture 11: Recursion'],
      [6, 'note', 'note', 'Recursion, in my own words'],
      [6, 'file', 'lab', 'Lab 5: Drawing a tree'],
      [5, 'file', 'slides', 'Lecture 10: Lists and loops'],
      [5, 'link', 'reading', 'Loop exercises'],
      [4, 'file', 'slides', 'Lecture 8: Functions'],
      [4, 'recording', 'lecture', 'Lecture 8 recording'],
      [null, 'file', 'outline', 'Paper outline'],
    ],
  },
  {
    name: 'STATS111',
    title: 'Statistics for Science',
    colour: 'green',
    items: [
      [6, 'file', 'slides', 'Confidence intervals'],
      [5, 'file', 'slides', 'The normal distribution'],
      [5, 'note', 'note', 'When to use a t-test'],
      [null, 'file', 'past-paper', 'Practice test A'],
    ],
  },
  {
    name: 'MATHS101',
    title: 'Introduction to Calculus',
    colour: 'ochre',
    items: [
      [6, 'file', 'slides', 'Integration by parts'],
      [5, 'file', 'tutorial', 'Tutorial 4: The chain rule'],
    ],
  },
  { name: 'PHILO102', title: 'Introduction to Logic', colour: 'plum', items: [] },
];

/** Fills an empty library with four papers in week 6 of a term. Does nothing if there are papers already. */
export async function seedDemo(db: Database, today = localDate()): Promise<boolean> {
  return db.write(async (tx) => {
    if ((await tx.papers.list({ deleted: 'include' })).length) return false;
    const term = await tx.terms.create({ name: 'Demo term', startDate: termStartFrom(today, 6), weekCount: 12 });
    const ids: string[] = [];
    for (const { items, ...paper } of PAPERS) {
      const { id: paperId } = await addPaper(tx, { ...paper, termId: term.id });
      ids.push(paperId);
      for (const [position, [week, type, kind, title]] of items.entries()) {
        let noteId: string | null = null;
        if (type === 'note') {
          noteId = (await tx.notes.create({ title, paperId, body: `# ${title}\n\nThis is a demo note.` })).id;
        }
        await tx.items.create({
          paperId, type, kind, title, week, position, noteId, url: type === 'link' ? 'https://example.com/' : null,
        });
      }
    }
    const [compx, stats, maths] = ids as [string, string, string];
    const lab = await tx.tasks.create({ paperId: compx, kind: 'assignment', title: 'Lab 5', dueDate: addDays(today, 1), dueTime: '17:00', week: 6 });
    const test = await tx.tasks.create({ paperId: stats, kind: 'test', title: 'Test 1', dueDate: addDays(today, 9), week: 7 });
    await tx.tasks.create({ paperId: maths, kind: 'todo', title: 'Redo tutorial 4, question 3' });

    const slots = [
      [compx, 'lecture', 1, '09:00', '09:50', 'Hall A'], [compx, 'lecture', 3, '09:00', '09:50', 'Hall A'], [compx, 'lab', 4, '13:00', '15:00', 'Lab 2'],
      [stats, 'lecture', 1, '11:00', '11:50', 'Hall B'], [stats, 'lecture', 4, '11:00', '11:50', 'Hall B'], [stats, 'tutorial', 5, '10:00', '10:50', 'Room 12'],
      [maths, 'lecture', 2, '14:00', '14:50', 'Hall A'], [maths, 'lecture', 4, '14:00', '14:50', 'Hall A'],
    ] as const;
    for (const [paperId, kind, weekday, startTime, endTime, location] of slots) {
      await tx.classes.create({ paperId, termId: term.id, kind, weekday, startTime, endTime, location });
    }
    const marks = [
      [compx, 'Labs 1 to 4', 10, 34, 40, null], [compx, 'Test 1', 20, 31, 40, null], [compx, 'Lab 5', 5, null, 10, lab.id], [compx, 'Project', 25, null, 100, null],
      [compx, 'Exam', 40, null, 100, null], [stats, 'Test 1', 20, null, 40, test.id],
    ] as const;
    for (const [paperId, title, weight, score, outOf, taskId] of marks) await tx.assessments.create({ paperId, title, weight, score, outOf, taskId });
    await tx.settings.put('welcomed', { value: true });
    return true;
  });
}
