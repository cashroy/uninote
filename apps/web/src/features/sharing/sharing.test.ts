import 'fake-indexeddb/auto';
import { addPaper, type Database, newId, openDatabase, type Paper } from '@uninote/core';
import type { SharedPaper } from '@uninote/core/share';
import { beforeEach, describe, expect, it } from 'vitest';
import { newNote } from '../notes/save';
import { codeIn, linkFor } from './api';
import { cleanCopy, cleanMarkdown, isMisleading } from './clean';
import { gatherItem, gatherPaper } from './gather';
import { takeItem, takePaper } from './take';

let db: Database;
let paper: Paper;
beforeEach(async () => {
  db = await openDatabase({ name: `share-${newId()}` });
  await db.settings.put('welcomed', { value: true });
  paper = await db.write((tx) => addPaper(tx, { name: 'COMPX203', title: 'Computer Systems' }));
});
const clean = (body: string) => {
  const left = { pictures: 0, links: 0 };
  return { text: cleanMarkdown(body, left), ...left };
};

describe('taking out what must not travel', () => {
  it('keeps the writing as it was', () => {
    const body = '# Heaps\n\nA **heap** is $O(\\log n)$, see [this](https://example.com/heap).\n\n- [x] one\n- [ ] two\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n```js\nlet a = 1;\n```';
    expect(clean(body)).toEqual({ text: body, pictures: 0, links: 0 });
  });
  it('keeps maths and code with & and = in it', () => {
    const body = '$$\nx &= 5\n$$\n\n```c\nif (a&&b==c) d=a&b;\n```';
    expect(clean(body)).toEqual({ text: body, pictures: 0, links: 0 });
  });
  it('takes out pictures, wherever they are from', () => {
    expect(clean('Look:\n\n![My room](uninote:file/abc)\n\nand ![x](https://evil.example/track.png) this.')).toEqual({ text: 'Look:\n\nand  this.', pictures: 2, links: 0 });
    expect(clean('- ![a](uninote:file/a)\n- b')).toMatchObject({ pictures: 1, text: expect.stringContaining('- b') as string });
  });
  it('unlinks what is private or only works for the maker, and keeps the words', () => {
    expect(clean('[Week 3](uninote:item/abc), [slides](https://moodle.example.ac.nz/pluginfile.php/1/a.pdf), [Sam](mailto:sam@example.com) and [this](https://example.com).')).toEqual({
      text: 'Week 3, slides, Sam and [this](https://example.com).', pictures: 0, links: 3,
    });
  });
  it('takes private addresses out of text and code', () => {
    const { text, links } = clean('Go to https://moodle.example.ac.nz/calendar/export.php?token=abc now.\n\n```\ncurl https://example.com/?api_key=5\n```');
    expect(text).not.toMatch(/token|api_key/);
    expect(links).toBe(2);
  });
  it('shows where a link really goes', () => {
    expect(clean('[https://bank.example](https://evil.example/x)').text).toBe('<https://evil.example/x>');
    expect(isMisleading('www.example.com/a', 'https://example.com/b')).toBe(false);
    expect(isMisleading('the bank', 'https://evil.example')).toBe(false);
    expect(isMisleading('bank.example', 'https://evil.example')).toBe(true);
  });
  it('gives the same answer the second time, which is when it is opened', () => {
    const once = clean('![a](uninote:x)\n\n> [b](uninote:y) https://moodle.example.edu/?token=1\n\n1. c').text;
    expect(clean(once)).toEqual({ text: once, pictures: 0, links: 0 });
  });
  it('refuses anything that is not a copy', () => {
    for (const bad of [null, 5, {}, { kind: 'note' }, { kind: 'deck', title: 'x', cards: 'no' }]) expect(cleanCopy(bad)).toBeNull();
    expect(cleanCopy({ kind: 'note', title: 'x', body: '![only a picture](https://a.example/b.png)' })).toBeNull();
  });
  it('finds the code in a link', () => {
    const code = 'Ab_-'.repeat(5) + 'xy';
    for (const text of [code, ` https://uninote.cashroy.uk/app/shared#${code}\n`]) expect(codeIn(text)).toBe(code);
    for (const text of ['', 'https://uninote.cashroy.uk/app/shared', `${code}z`, `https://evil.example/?${code}`]) expect(codeIn(text)).toBeNull();
    expect(typeof linkFor).toBe('function');
  });
});

describe('a note and flashcards', () => {
  it('go across with new ids, and nothing else', async () => {
    const itemId = await newNote(db, { paperId: paper.id, week: 3, title: 'Heaps', body: 'A heap.' });
    const { copy } = await gatherItem(db, (await db.items.get(itemId))!);
    expect(copy).toEqual({ kind: 'note', title: 'Heaps', body: 'A heap.' });
    const added = await takeItem(db, copy as never, { paperId: paper.id });
    const items = await db.items.list({ where: { paperId: paper.id } });
    expect(items.map((i) => i.title)).toEqual(['Heaps', 'Heaps']);
    expect(new Set(items.map((i) => i.noteId)).size).toBe(2);
    await added.undo();
    expect((await db.items.list()).map((i) => i.id)).toEqual([itemId]);
    expect(await db.notes.list()).toHaveLength(1);
  });
  it('leave behind how well the cards are known', async () => {
    const deck = await db.decks.create({ paperId: paper.id, title: 'Cards' });
    await db.cards.create({ deckId: deck.id, front: 'b', back: '2', position: 1, state: 'review', stability: 9, reps: 4, dueAt: 5 });
    await db.cards.create({ deckId: deck.id, front: 'a', back: '1', position: 0 });
    const item = await db.items.create({ paperId: paper.id, type: 'deck', title: 'Cards', deckId: deck.id });
    const { copy } = await gatherItem(db, item);
    expect(copy).toEqual({ kind: 'deck', title: 'Cards', cards: [{ front: 'a', back: '1' }, { front: 'b', back: '2' }] });
    const added = await takeItem(db, copy as never, { newPaper: 'STATS111' });
    const made = (await db.papers.list()).find((p) => p.name === 'STATS111')!;
    const [theirs] = await db.decks.list({ where: { paperId: made.id } });
    expect((await db.cards.list({ where: { deckId: theirs!.id } })).map((c) => [c.front, c.state, c.reps, c.dueAt])).toEqual(expect.arrayContaining([['a', 'new', 0, null], ['b', 'new', 0, null]]));
    await added.undo();
    expect((await db.papers.list()).map((p) => p.name)).toEqual(['COMPX203']);
    expect(await db.cards.list()).toHaveLength(2);
  });
});

describe('the setup of a paper', () => {
  const term = { name: 'Semester 1', startDate: '2027-03-01', weekCount: 12, breaks: [{ label: 'Easter', startDate: '2027-03-22', weeks: 1 }] };
  async function fill() {
    const made = await db.terms.create(term);
    paper = await db.papers.update(paper.id, { termId: made.id, targetGrade: 85 });
    const test = await db.tasks.create({ paperId: paper.id, kind: 'test', title: 'Test 1', dueDate: '2027-03-30', dueTime: '18:00', details: 'SECRET', doneAt: 5, week: 4 });
    await db.tasks.create({ paperId: paper.id, kind: 'todo', title: 'SECRET to-do' });
    await db.tasks.create({ paperId: paper.id, kind: 'assignment', title: 'Lab 2' });
    await db.assessments.create({ paperId: paper.id, title: 'Test 1', weight: 20, score: 17, outOf: 20, taskId: test.id, position: 1 });
    await db.assessments.create({ paperId: paper.id, title: 'Turning up', weight: 5, position: 0 });
    await db.classes.create({ paperId: paper.id, termId: made.id, kind: 'lab', title: '', weekday: 2, startTime: '10:00', endTime: '12:00', location: 'R1', weeks: [2, 4], source: 'timetable', externalId: 'SECRET' });
  }
  const setup = async (classes = true) => (await gatherPaper(db, paper, { work: true, classes })).copy as SharedPaper;

  it('has what counts and when, and never a mark, a note or a to-do', async () => {
    await fill();
    const copy = await setup();
    expect(copy).toEqual({
      kind: 'paper', title: 'COMPX203', about: 'Computer Systems', colour: paper.colour, term,
      work: [
        { title: 'Turning up', kind: null, weight: 5, dueDate: null, dueTime: null },
        { title: 'Test 1', kind: 'test', weight: 20, dueDate: '2027-03-30', dueTime: '18:00' },
        { title: 'Lab 2', kind: 'assignment', weight: null, dueDate: null, dueTime: null },
      ],
      classes: [{ kind: 'lab', title: '', weekday: 2, startTime: '10:00', endTime: '12:00', location: 'R1', weeks: [2, 4] }],
    });
    expect((await setup(false)).classes).toEqual([]);
    expect((await gatherPaper(db, paper, { work: false, classes: false })).copy).toMatchObject({ work: [], classes: [] });
  });
  it('is added next to what is there, with its own week numbers', async () => {
    await fill();
    const copy = await setup();
    const other = await openDatabase({ name: `share-${newId()}` });
    const added = await takePaper(other, copy);
    const [made] = await other.papers.list();
    expect(made).toMatchObject({ name: 'COMPX203', title: 'Computer Systems', targetGrade: null });
    expect(await other.terms.list()).toMatchObject([term]);
    const tasks = await other.tasks.list();
    expect(tasks.find((t) => t.title === 'Test 1')).toMatchObject({ week: 4, doneAt: null, details: '', source: 'manual' });
    const marks = (await other.assessments.list()).sort((a, b) => a.position - b.position);
    expect(marks.map((a) => [a.title, a.score, a.taskId])).toEqual([['Turning up', null, null], ['Test 1', null, tasks.find((t) => t.title === 'Test 1')!.id]]);
    expect(await other.classes.list()).toMatchObject([{ weeks: [2, 4], paperId: made!.id }]);
    expect((await other.settings.get('welcomed'))?.value).toBe(true);
    await added.undo();
    expect([await other.papers.list(), await other.terms.list(), await other.tasks.list(), await other.classes.list()]).toEqual([[], [], [], []]);
  });
  it('uses the term that is already there, and moves the week numbers to it', async () => {
    await fill();
    const copy = await setup();
    const other = await openDatabase({ name: `share-${newId()}` });
    const own = await other.terms.create({ name: 'Mine', startDate: '2027-02-22', weekCount: 12, breaks: [] });
    await takePaper(other, copy);
    expect(await other.terms.list()).toHaveLength(1);
    expect((await other.papers.list())[0]!.termId).toBe(own.id);
    // Their week 2 is our 3. Their week 4 comes after a break that ours does not have.
    expect((await other.classes.list())[0]!.weeks).toEqual([3, 6]);
    expect((await other.tasks.list()).find((t) => t.title === 'Test 1')!.week).toBe(6);
  });
});
