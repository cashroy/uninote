import 'fake-indexeddb/auto';
import { type Database, type DesktopFile, type DesktopV1Library, FileStore, indexedDbBackend, newId, openDatabase, TABLE_NAMES } from '@uninote/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { deleteItems } from '../../papers/items';
import { readV1Cards } from './read';
import { type Choices, importV1, kindOf, preview, type Running, scheduleFrom, wholeWeeks } from './run';

const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const TODAY = '2026-04-15';
const A = 'library/2026/Semester A/COMPX101';
const text: Record<string, string> = {
  [`${A}/Lecture Notes/Week 2 lecture.pdf`]: 'pdf one',
  [`${A}/Lecture Notes/Week 2 lecture — Flashcards (Q&A).md`]: '# Cards\n\n**Q:** One?\n**A:** 1\n\n**Q:** Two?\n**A:** 2\n\n---\n\n**Q:** Three?\n**A:** 3',
  [`${A}/Lecture Notes/Week 2 lecture — Plain-language explainer.md`]: 'It is like a queue.',
  [`${A}/Notes/My note.md`]: `# Mine\r\n![x](data:image/png;base64,${PIXEL})\r\nEnd`,
  [`${A}/Assignments/Essay.docx`]: 'essay',
  [`${A}/Other/Same again.pdf`]: 'pdf one',
  [`${A}/Other/Unlisted.pdf`]: 'nobody knows',
  [`${A}/_Scratchpad.md`]: 'scribble',
  'library/2026/Semester A/_Tests/Test 1/Study Material.md': 'Learn this',
  'library/2025/Semester B/STATS111/Readings/Old.pdf': 'old',
};
const files: Record<string, DesktopFile> = Object.fromEntries(Object.entries(text).map(([place, words]) => [place, { ref: place, name: place.split('/').at(-1)!, size: words.length, modifiedAt: 5 }]));
const doc = (id: string, paperId: string, category: string, place: string, more = {}) => ({ id, paperId, category, fileName: place.split('/').at(-1), absPath: place, textPath: null, summaries: [], uploadedAt: '2026-03-10T01:00:00.000Z', ...more });
const library = {
  years: [
    { id: 'y0', name: '2025', semesters: [{ id: 's0', name: 'Semester B', papers: [{ id: 'p0', code: 'STATS111', name: 'Statistics' }] }] },
    { id: 'y1', name: '2026', semesters: [{ id: 's1', name: 'Semester A', papers: [{ id: 'p1', code: 'COMPX101', name: 'Programming' }] }] },
  ],
  docs: [
    doc('d1', 'p1', 'Lecture Notes', `${A}/Lecture Notes/Week 2 lecture.pdf`, {
      week: 2,
      summaries: [
        { id: 'c1', mode: 'Flashcards (Q&A)', fileName: 'x.md', absPath: `${A}/Lecture Notes/Week 2 lecture — Flashcards (Q&A).md` },
        { id: 'e1', mode: 'Plain-language explainer', fileName: 'y.md', absPath: `${A}/Lecture Notes/Week 2 lecture — Plain-language explainer.md` },
      ],
    }),
    doc('d2', 'p1', 'Notes', `${A}/Notes/My note.md`, { isNote: true }),
    doc('d3', 'p1', 'Assignments', `${A}/Assignments/Essay.docx`, { dueDate: '2026-05-01' }),
    doc('d4', 'p1', 'Readings', `${A}/Readings/Gone.pdf`),
    doc('d5', 'p1', 'Other', `${A}/Other/Same again.pdf`),
    doc('d6', 'p0', 'Readings', 'library/2025/Semester B/STATS111/Readings/Old.pdf', { uploadedAt: '2025-07-20T01:00:00.000Z' }),
  ],
  flashcards: { c1: { cards: { 1: { reps: 3, intervalDays: 10, ease: 2.5, due: '2026-04-20T00:00:00.000Z' }, 2: { reps: 0, intervalDays: 0, ease: 2.1, due: '2026-04-01T00:00:00.000Z' } } } },
  docNotes: { d1: 'Asked in the test' },
  tests: [{ id: 't1', semesterId: 's1', paperId: 'p1', name: 'Test 1', docIds: ['d1', 'd5', 'gone'], pastPaperDocId: null, dueDate: '2026-04-30', materialPath: 'library/2026/Semester A/_Tests/Test 1/Study Material.md' }],
  assignments: [{ id: 'a1', semesterId: 's1', paperId: 'p1', name: 'Quiz', dueDate: '2026-03-20', kind: 'assignment' }, { id: 'a2', semesterId: 's1', paperId: 'p1', name: 'Final', dueDate: '2026-06-20', kind: 'exam' }],
  todos: [{ id: 'k1', text: 'Buy a pen', done: true, dueDate: null, createdAt: '2026-03-01T00:00:00.000Z' }],
  events: [{ id: 'v1', title: 'Anzac Day', date: '2026-04-25', endDate: null, kind: 'holiday', note: '' }, { id: 'v2', title: 'Odd one', date: 'soon' }],
  timetable: {
    entries: [{ id: 'l1', dayIndex: 0, day: 'Monday', start: '9:00', end: '10:00', title: 'COMPX 101 Lecture', location: 'L.G.01', type: 'Lecture' }, { id: 'l2', day: 'Friday', start: '', title: 'Broken' }],
    termStart: '2026-03-02', termEnd: '2026-06-12', breaks: [{ start: '2026-04-03', end: '2026-04-17', label: 'Mid-semester' }, { start: '2026-06-01', end: '2026-06-01', label: 'King’s Birthday' }],
  },
};
const found = (more: object = {}): DesktopV1Library => ({ folder: 'UniNote', library: { ...library, ...more }, settings: { theme: 'dark', dateFormat: 'dmy' }, files, unreadable: [] });
const NOW: Choices = { current: 's1', start: '2026-03-02' };
const load: Running['load'] = async (file) => new File([text[file.ref]!], file.name, { type: file.name.endsWith('.pdf') ? 'application/pdf' : '' });

let db: Database;
let store: FileStore;
beforeEach(async () => {
  db = await openDatabase({ name: `t-${newId()}` });
  store = new FileStore(db, [indexedDbBackend(db)]);
});
const run = (choices = NOW, more: Partial<Running> = {}, from = found()) => importV1(db, store, from, choices, { load, today: TODAY, ...more });
const everything = async () =>
  Object.fromEntries(await Promise.all(TABLE_NAMES.map(async (name) => [name, (await db[name].list({ deleted: 'include' })).length] as const)));

describe('looking at a version 1 library', () => {
  it('says what is there and what is not, before anything is changed', async () => {
    const seen = preview(found(), TODAY);
    expect(seen.counts).toMatchObject({ papers: 2, files: 5, notes: 3, summaries: 2, decks: 1, todos: 1, classes: 1, dates: 5 });
    expect(seen.semesters.map((s) => s.name)).toEqual(['Semester B 2025', 'Semester A 2026']);
    expect(seen.suggested).toEqual(NOW);
    expect(seen.problems.map((p) => p.what).sort()).toEqual(['Broken, in the timetable', 'Gone.pdf', 'Odd one', 'Unlisted.pdf']);
    expect(Object.values(await everything()).every((n) => n === 0)).toBe(true);
  });
  it.each([[null], [{}], [{ years: 'x', docs: [null, 3, {}], tests: {}, timetable: [], flashcards: [1], docNotes: 4 }], [{ years: [{ semesters: [{ papers: [{ id: 'p', code: 'A' }] }] }] }]])('takes %j without falling over', async (odd) => {
    const from = { ...found(), library: odd };
    expect(() => preview(from)).not.toThrow();
    await expect(run({ current: null, start: null }, {}, from)).resolves.toBeDefined();
  });
});

describe('bringing it over', () => {
  it('puts everything where it belongs', async () => {
    const report = await run();
    expect(report.added).toMatchObject({ papers: 2, files: 3, notes: 3, summaries: 2, decks: 1, todos: 1, classes: 1 });
    const [now, old] = [await db.papers.get('v1-paper-p1'), await db.papers.get('v1-paper-p0')];
    expect(now).toMatchObject({ name: 'COMPX101', title: 'Programming', archivedAt: null, termId: 'v1-term-s1' });
    expect(old!.archivedAt).not.toBeNull();
    expect(await db.terms.get('v1-term-s1')).toMatchObject({ startDate: '2026-03-02', weekCount: 13, breaks: [{ startDate: '2026-04-06', weeks: 2 }] });
    expect(await db.terms.get('v1-term-s0')).toMatchObject({ archivedAt: expect.any(Number) as number, startDate: expect.stringMatching(/^2025-07/) as string });
    expect(await db.items.get('v1-doc-d1')).toMatchObject({ kind: 'slides', week: 2, title: 'Week 2 lecture', type: 'file' });

    const note = (await db.notes.get('v1-doc-d2-text'))!;
    expect(note.body).toMatch(/^# Mine\n!\[x\]\(uninote:files\/[0-9a-f]{64}\)\nEnd$/);
    expect(await db.notes.get('v1-beside-d1-text')).toMatchObject({ itemId: 'v1-doc-d1', body: 'Asked in the test' });
    expect((await db.notes.get('v1-pad-p1-text'))!.body).toBe('scribble');
    expect(await db.summaries.get('v1-made-e1-made')).toMatchObject({ kind: 'explainer', engine: 'v1', noteId: 'v1-made-e1-text', sources: [{ itemId: 'v1-doc-d1' }] });

    const cards = (await db.cards.list({ where: { deckId: 'v1-made-c1-deck' } })).sort((a, b) => a.position - b.position);
    expect(cards.map((c) => [c.front, c.back, c.state])).toEqual([['One?', '1', 'new'], ['Two?', '2', 'review'], ['Three?', '3', 'new']]);
    expect(cards[1]).toMatchObject({ stability: 10, reps: 3, dueAt: Date.parse('2026-04-20'), lastReviewedAt: Date.parse('2026-04-10') });

    // The second copy of a file is the same item, and the test still covers it.
    expect(await db.tasks.get('v1-test-t1')).toMatchObject({ kind: 'test', coverage: ['v1-doc-d1'], doneAt: null });
    expect(await db.tasks.get('v1-task-a1')).toMatchObject({ doneAt: expect.any(Number) as number });
    expect(await db.tasks.get('v1-task-a2')).toMatchObject({ kind: 'exam', doneAt: null });
    expect(await db.tasks.get('v1-due-d3')).toMatchObject({ dueDate: '2026-05-01', title: 'Essay' });
    expect(await db.classes.get('v1-class-l1')).toMatchObject({ weekday: 1, startTime: '09:00', paperId: 'v1-paper-p1', kind: 'lecture', termId: 'v1-term-s1' });
    expect((await db.events.list()).map((e) => e.title).sort()).toEqual(['Anzac Day', 'King’s Birthday', 'Mid-semester']);
    expect((await db.settings.get('theme'))!.value).toBe('dark');
    expect((await db.settings.get('welcomed'))!.value).toBe(true);
    expect(report.open).toBe('v1-paper-p1');
  });

  it('changes nothing the second time, whatever was renamed, moved or deleted since', async () => {
    await run();
    await db.papers.update('v1-paper-p1', { name: 'Programming' });
    await db.notes.update('v1-doc-d2-text', { body: 'Mine now' });
    await deleteItems(db, ['v1-doc-d3']);
    await db.settings.put('theme', { value: 'light' });
    const before = await everything();
    const again = await run();
    expect(await everything()).toEqual(before);
    expect(Object.values(again.added).every((n) => n === 0)).toBe(true);
    expect((await db.notes.get('v1-doc-d2-text'))!.body).toBe('Mine now');
    expect(await db.items.get('v1-doc-d3')).toBeUndefined();
    expect((await db.settings.get('theme'))!.value).toBe('light');
  });

  it('carries on after being stopped at any point, and ends up the same', async () => {
    await run();
    const whole = await everything();
    for (let stopAt = 1; stopAt <= 8; stopAt++) {
      db = await openDatabase({ name: `t-${newId()}` });
      store = new FileStore(db, [indexedDbBackend(db)]);
      const stopper = new AbortController();
      let n = 0;
      await expect(run(NOW, { signal: stopper.signal, onProgress: () => void (++n === stopAt && stopper.abort()) })).rejects.toThrow();
      await run();
      expect(await everything(), `stopped at ${stopAt}`).toEqual(whole);
    }
  });

  it('joins a paper that is here already, and still knows it after a new name', async () => {
    await db.terms.create({ id: 'mine', startDate: '2026-03-02' });
    await db.papers.create({ id: 'here', name: 'compx 101', termId: 'mine' });
    await run();
    expect((await db.papers.list()).map((p) => p.id).sort()).toEqual(['here', 'v1-paper-p0']);
    expect(await db.items.get('v1-doc-d1')).toMatchObject({ paperId: 'here' });
    expect(await db.classes.get('v1-class-l1')).toMatchObject({ termId: 'mine' });
    // Their own term is left alone, so its breaks come as events.
    expect((await db.events.list()).map((e) => e.title)).toContain('Mid-semester');
    await db.papers.update('here', { name: 'Coding' });
    await run();
    expect(await db.papers.list()).toHaveLength(2);
  });

  it('leaves out what was in a paper that was deleted, and does not bring the paper back', async () => {
    await run();
    await db.write(async (tx) => {
      for (const i of await tx.items.list({ where: { paperId: 'v1-paper-p1' } })) await tx.items.remove(i.id);
      await tx.papers.remove('v1-paper-p1');
    });
    await run();
    expect(await db.papers.get('v1-paper-p1')).toBeUndefined();
    expect(await db.items.list({ where: { paperId: 'v1-paper-p1' } })).toEqual([]);
  });

  it('lists a file that cannot be read, and carries on without it', async () => {
    const report = await run(NOW, { load: async (f) => (f.name === 'Essay.docx' ? null : load(f)) });
    expect(report.problems).toContainEqual({ what: 'Essay.docx', where: 'COMPX101', why: 'The file could not be read' });
    expect(report.added.files).toBe(2);
    // Next time it can.
    expect((await run()).added.files).toBe(1);
  });
});

describe('small rules', () => {
  it('reads cards the way version 1 did, so that each keeps its schedule', () => {
    expect(readV1Cards('1. **Q:** a\n   **A:** b\n2. **Q**: c\n**A**: d\n**Q:** e\n**A:**')).toEqual([{ front: 'a', back: 'b' }, { front: 'c', back: 'd' }]);
  });
  it('keeps difficulty within what the new schedule takes', () => {
    expect(scheduleFrom({ reps: 2, interval: 900, ease: 1.3, due: 9e12 })).toMatchObject({ stability: 365, difficulty: 9.8 });
    expect(scheduleFrom({ reps: 2, interval: 0, ease: 9, due: 9e12 })).toMatchObject({ stability: 1, difficulty: 1 });
  });
  it('knows whole weeks off from a long weekend', () => {
    expect(wholeWeeks({ start: '2026-04-06', end: '2026-04-17', label: '' })).toMatchObject({ startDate: '2026-04-06', weeks: 2 });
    expect(wholeWeeks({ start: '2026-04-04', end: '2026-04-12', label: '' })).toMatchObject({ startDate: '2026-04-06', weeks: 1 });
    expect(wholeWeeks({ start: '2026-04-03', end: '2026-04-06', label: '' })).toBeNull();
  });
  it.each([['Lecture Notes', 'a.pdf', 'slides'], ['Lecture Notes', 'a.docx', 'lecture'], ['Past Papers', 'x.pdf', 'past-paper'], ['My own type', 'Lab 3.pdf', 'lab'], ['Other', 'x.zip', 'other']])('files %s, %s as %s', (category, name, kind) => {
    expect(kindOf({ category, name })).toBe(kind);
  });
});
