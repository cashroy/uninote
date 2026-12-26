import 'fake-indexeddb/auto';
import { type Database, newId, openDatabase } from '@uninote/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { writeCalendar } from './export';
import { NotCalendarError, readCalendar } from './ics';
import { assignCourse, asTask, importEvents, undoImport } from './import';

const NZ = 'Pacific/Auckland';
/** Made up, in the shape Moodle's export has: times in UTC, deadlines with no length, the course as a category. */
const event = (uid: string, title: string, start: string, end = start, more = '') =>
  `BEGIN:VEVENT\r\nUID:${uid}@moodle.example.edu\r\nSUMMARY:${title}\r\nDTSTAMP:20270301T000000Z\r\nDTSTART:${start}\r\nDTEND:${end}\r\n${more}END:VEVENT\r\n`;
const calendar = (...events: string[]) => `BEGIN:VCALENDAR\r\nMETHOD:PUBLISH\r\nPRODID:-//Moodle Pty Ltd//NONSGML Moodle Version 2026//EN\r\nVERSION:2.0\r\n${events.join('')}END:VCALENDAR\r\n`;
const inCourse = 'CATEGORIES:COMPX103-27A\r\n';
const essay = event('1', 'Essay 1 is due', '20270319T040000Z', undefined, inCourse);
const only = (text: string, zone = NZ) => readCalendar(text, zone).events[0]!;

describe('reading calendar files', () => {
  it('reads a Moodle deadline on the university clock', () => {
    expect(only(calendar(essay))).toMatchObject({ title: 'Essay 1 is due', startDate: '2027-03-19', startTime: '17:00', instant: true, course: 'COMPX103-27A' });
    // The same deadline after New Zealand's clocks go back is an hour different in UTC.
    expect(only(calendar(event('2', 'x', '20270409T050000Z')))).toMatchObject({ startDate: '2027-04-09', startTime: '17:00' });
  });
  it('joins folded lines and undoes escapes', () => {
    const e = only(calendar(event('1', 'Essay on cats\\, dogs\r\n  and\r\n\t birds\\; part 1', '20270319T040000Z', undefined, 'DESCRIPTION:One\\nTwo\\\\n\r\n')));
    expect(e.title).toBe('Essay on cats, dogs and birds; part 1');
    expect(e.details).toBe('One\nTwo\\n');
  });
  it('reads named zones, whole days, lengths, and times with no zone', () => {
    const at = (lines: string) => only(calendar(`BEGIN:VEVENT\nUID:1\nSUMMARY:x\n${lines}\nEND:VEVENT\n`));
    expect(at('DTSTART;TZID="Europe/London":20270329T090000\nDURATION:PT1H30M')).toMatchObject({ startDate: '2027-03-29', startTime: '21:00', endTime: '22:30' });
    expect(at('DTSTART;VALUE=DATE:20270405\nDTEND;VALUE=DATE:20270410')).toMatchObject({ startDate: '2027-04-05', startTime: null, endDate: '2027-04-09', endTime: null });
    expect(at('DTSTART;VALUE=DATE:20270405')).toMatchObject({ endDate: '2027-04-05' });
    expect(at('DTSTART:20270405T100000')).toMatchObject({ startTime: '10:00', instant: true });
  });
  it('says when it does not know a time zone', () => {
    const c = readCalendar(calendar('BEGIN:VEVENT\nUID:1\nSUMMARY:x\nDTSTART;TZID=Mars Standard Time:20270405T100000\nEND:VEVENT\n'), NZ);
    expect(c.unknownZones).toEqual(['Mars Standard Time']);
    expect(c.events[0]!.startTime).toBe('10:00');
  });
  it('repeats weekly classes at the same clock time, with gaps and moved dates', () => {
    const rule = (r: string, more = '') => readCalendar(calendar(
      `BEGIN:VEVENT\nUID:c\nSUMMARY:Lecture\nDTSTART;TZID=${NZ}:20270329T090000\nDTEND;TZID=${NZ}:20270329T095000\nRRULE:${r}\n${more}END:VEVENT\n`,
      'BEGIN:VEVENT\nUID:c\nSUMMARY:Lecture (moved)\nRECURRENCE-ID;TZID=Pacific/Auckland:20270412T090000\nDTSTART;TZID=Pacific/Auckland:20270413T100000\nEND:VEVENT\n',
    ), NZ);
    const c = rule('FREQ=WEEKLY;COUNT=5;BYDAY=MO', `EXDATE;TZID=${NZ}:20270405T090000\n`);
    expect(c.events.map((e) => `${e.startDate} ${e.startTime} ${e.title}`).sort()).toEqual([
      '2027-03-29 09:00 Lecture', '2027-04-13 10:00 Lecture (moved)', '2027-04-19 09:00 Lecture', '2027-04-26 09:00 Lecture',
    ]);
    expect(rule('FREQ=WEEKLY;UNTIL=20270418T205959Z').events).toHaveLength(3);
    expect(rule('FREQ=WEEKLY;UNTIL=20270418T210000Z').events).toHaveLength(4);
    expect(rule('FREQ=MONTHLY;BYDAY=2MO')).toMatchObject({ partRepeats: 1 });
    expect(rule('FREQ=DAILY').events.length).toBeLessThanOrEqual(401);
  });
  it('refuses what is not a calendar', () => {
    for (const text of ['', '<!DOCTYPE html><p>Log in', 'Invalid authentication', 'BEGIN:VCARD\nEND:VCARD', ' '.repeat(10)]) {
      expect(() => readCalendar(text, NZ)).toThrow(NotCalendarError);
    }
    expect(() => readCalendar(`BEGIN:VCALENDAR\n${'BEGIN:X\n'.repeat(50)}`, NZ)).toThrow(NotCalendarError);
  });
  it('survives damaged and hostile files', () => {
    const c = readCalendar(calendar(
      event('1', 'Bad date', '20270231T000000Z'), event('2', 'Bad time', '20270301T990000Z'), 'BEGIN:VEVENT\nSUMMARY:No date\nEND:VEVENT\n',
      event('3', `<img src=x onerror=alert(1)>\u202egnp.exe\u0007${'A'.repeat(5000)}`, '20270319T040000Z'), 'garbage\n;;;:::\n:\n',
      event('__proto__', 'constructor', '20270320T040000Z'), event('4', 'Backwards', '20270319T040000Z', '20270310T040000Z'),
    ), NZ);
    expect(c.skipped).toBe(3);
    expect(c.events.map((e) => e.title.length)).toEqual([200, 11, 9]);
    expect(c.events[0]!.title).toMatch(/^<img src=x onerror=alert\(1\)>gnp\.exeAAA/);
    expect(c.events[2]).toMatchObject({ startDate: '2027-03-19', endDate: '2027-03-19' });
  });
  it('is bounded in size and time', () => {
    const started = performance.now();
    const many = calendar(...Array.from({ length: 7000 }, (_, i) => event(String(i), 'x', '20270319T040000Z')));
    expect(readCalendar(many, NZ)).toMatchObject({ cut: true });
    expect(readCalendar(many, NZ).events).toHaveLength(5000);
    const bomb = calendar(...Array.from({ length: 3000 }, (_, i) => event(String(i), 'x', '20270319T040000Z', undefined, 'RRULE:FREQ=DAILY\r\n')));
    expect(readCalendar(bomb, NZ).events.length).toBeLessThanOrEqual(5000);
    readCalendar(`BEGIN:VCALENDAR\n${'A'.repeat(1_900_000)}\n END`, NZ);
    readCalendar(`BEGIN:VCALENDAR\nX:${'\n a'.repeat(600_000)}`, NZ);
    expect(performance.now() - started).toBeLessThan(8000);
  });
  it('tells deadlines from events', () => {
    const as = (title: string, more = inCourse) => asTask(only(calendar(event('1', title, '20270319T040000Z', undefined, more))));
    expect(as('Essay 1 is due')).toEqual({ title: 'Essay 1', kind: 'assignment' });
    expect(as('Quiz 2 closes')).toEqual({ title: 'Quiz 2', kind: 'test' });
    expect(as('Quiz 2 opens')).toBeNull();
    expect(as('Abgabe Hausarbeit')).toEqual({ title: 'Abgabe Hausarbeit', kind: 'assignment' });
    expect(as('Call home', '')).toBeNull();
    expect(asTask(only(calendar(event('1', 'Lecture', '20270319T040000Z', '20270319T050000Z', inCourse))))).toBeNull();
  });
});

describe('importing', () => {
  let db: Database;
  let paperId: string;
  const run = async (text: string, today = '2027-03-10', feed = 'moodle.example.edu') =>
    importEvents(db, readCalendar(text, NZ).events, { feed, source: 'moodle', papers: await db.papers.list(), today });
  beforeEach(async () => {
    db = await openDatabase({ name: `cal-${newId()}` });
    paperId = (await db.papers.create({ name: 'COMPX103' })).id;
  });
  const lab = event('2', 'Drop-in lab', '20270322T010000Z', '20270322T020000Z', inCourse);
  const theTask = async () => (await db.tasks.list())[0]!;

  it('adds deadlines as tasks and the rest as events, in the right paper', async () => {
    expect(await run(calendar(essay, lab))).toMatchObject({ added: 2, updated: 0, kept: 0, past: 0, missing: 0, courses: [] });
    expect(await theTask()).toMatchObject({ title: 'Essay 1', dueDate: '2027-03-19', dueTime: '17:00', paperId, kind: 'assignment', source: 'moodle' });
    expect((await db.events.list())[0]).toMatchObject({ title: 'Drop-in lab', startTime: '14:00', endTime: '15:00', paperId });
  });
  it('changes nothing the second time, not even the log', async () => {
    await run(calendar(essay, lab));
    const before = await db.log.position();
    expect(await run(calendar(essay, lab))).toMatchObject({ added: 0, updated: 0 });
    expect(await db.log.position()).toEqual(before);
    expect(await db.tasks.list()).toHaveLength(1);
  });
  it('moves with the calendar, and keeps ticks and changes the student made', async () => {
    await run(calendar(essay));
    const { id } = await theTask();
    await db.tasks.update(id, { title: 'Essay on cats', doneAt: 5, kind: 'todo' });
    const later = event('1', 'Essay 1 (extended) is due', '20270326T040000Z', undefined, inCourse);
    expect(await run(calendar(later))).toMatchObject({ updated: 1, kept: 1 });
    expect(await theTask()).toMatchObject({ title: 'Essay on cats', dueDate: '2027-03-26', doneAt: 5, kind: 'todo' });
    expect((await theTask()).imported!.fields.title).toBe('Essay 1 (extended)');
  });
  it('does not take back a date the student changed', async () => {
    await run(calendar(essay));
    await db.tasks.update((await theTask()).id, { dueDate: '2027-03-17' });
    await run(calendar(event('1', 'Essay 1 is due', '20270326T040000Z', undefined, inCourse)));
    expect(await theTask()).toMatchObject({ dueDate: '2027-03-17', dueTime: '17:00' });
  });
  it('leaves deleted things deleted, and a removed paper removed', async () => {
    await run(calendar(essay, lab));
    await db.tasks.remove((await theTask()).id);
    await db.events.update((await db.events.list())[0]!.id, { paperId: null });
    await run(calendar(essay, lab));
    expect(await db.tasks.list()).toEqual([]);
    expect((await db.events.list())[0]!.paperId).toBeNull();
  });
  it('can take a whole import back, and be tried again', async () => {
    await undoImport(db, (await run(calendar(essay, lab))).made);
    expect([...(await db.tasks.list()), ...(await db.events.list())]).toEqual([]);
    expect(await run(calendar(essay, lab))).toMatchObject({ added: 2 });
    expect(await theTask()).toMatchObject({ title: 'Essay 1', paperId });
  });
  it('gives the same ids on two devices, so sync joins them', async () => {
    const other = await openDatabase({ name: `cal-${newId()}` });
    await run(calendar(essay));
    await importEvents(other, readCalendar(calendar(essay), 'UTC').events, { feed: 'f', source: 'moodle', papers: [], today: '2027-03-10' });
    await other.applyChanges(await db.log.since(0));
    expect(await other.tasks.list()).toHaveLength(1);
  });
  it('marks what has gone but never deletes, and only inside the time the calendar covers', async () => {
    const far = event('3', 'Report is due', '20270501T040000Z', undefined, inCourse);
    await run(calendar(essay, lab, far));
    expect(await run(calendar(lab))).toMatchObject({ missing: 1 });
    const tasks = await db.tasks.list();
    expect(tasks.map((t) => [t.title, t.imported!.missing]).sort()).toEqual([['Essay 1', true], ['Report', false]]);
    expect(await run(calendar())).toMatchObject({ missing: 0 });
    await run(calendar(essay, lab));
    expect((await db.tasks.list()).some((t) => t.imported!.missing)).toBe(false);
  });
  it('leaves out what was over before the first import', async () => {
    expect(await run(calendar(essay, lab), '2027-03-20')).toMatchObject({ added: 1, past: 1 });
  });
  it('asks about courses it cannot place, and remembers the answer', async () => {
    const other = 'CATEGORIES:Zoology seminar\r\n';
    const first = event('8', 'Poster is due', '20270319T040000Z', undefined, other);
    expect((await run(calendar(first))).courses).toEqual(['Zoology seminar']);
    await db.write((tx) => assignCourse(tx, 'Zoology seminar', paperId));
    expect((await run(calendar(first, event('9', 'Talk is due', '20270320T040000Z', undefined, other)))).courses).toEqual([]);
    expect((await db.tasks.list()).map((t) => t.paperId)).toEqual([paperId, paperId]);
  });
});

describe('writing a calendar', () => {
  it('comes back the same through our own reader', async () => {
    const db = await openDatabase({ name: `cal-${newId()}` });
    const paper = await db.papers.create({ name: 'COMPX103' });
    const term = await db.terms.create({ startDate: '2027-03-29', weekCount: 2, name: '' });
    const task = await db.tasks.create({ title: 'Essay; part 1, “ünïcode” '.repeat(6).trim(), dueDate: '2027-04-09', dueTime: '17:00', paperId: paper.id });
    await db.tasks.create({ title: 'Whole day', dueDate: '2027-04-10' });
    await db.tasks.create({ title: 'Done', dueDate: '2027-04-10', doneAt: 1 });
    await db.classes.create({ title: 'Lecture', weekday: 1, startTime: '09:00', endTime: '09:50', paperId: paper.id, termId: term.id });
    const text = writeCalendar({
      tasks: await db.tasks.list(), events: [], classes: await db.classes.list(), papers: [paper], terms: [term], term, zone: NZ, today: '2027-03-29', now: 0,
    });
    expect(text.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
    const back = readCalendar(text, NZ).events.map((e) => [e.title, e.startDate, e.startTime, e.endTime]);
    expect(back).toHaveLength(4);
    expect(back).toContainEqual([`COMPX103: ${task.title}`, '2027-04-09', '17:00', '17:00']);
    expect(back).toContainEqual(['Whole day', '2027-04-10', null, null]);
    // Either side of the clock change on 4 April.
    expect(back).toContainEqual(['COMPX103: Lecture', '2027-03-29', '09:00', '09:50']);
    expect(back).toContainEqual(['COMPX103: Lecture', '2027-04-05', '09:00', '09:50']);
  });
});
