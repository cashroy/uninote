import type { Repeat } from '@uninote/core';
import { describe, expect, it } from 'vitest';
import { matchCourse, matchPaper } from './match';
import { dateOrder, keyOf, type QuickAddContext, readQuickAdd } from './quickAdd';
import { addMonths, anchored, comingDates, describeRepeat, firstDate, nextAfterDone, nextDate } from './repeat';
import { classesOn, formatWeeks, isOn, lanes, nextClass, parseWeeks } from './timetable';

const papers = [
  { id: 'c', name: 'COMPX103', title: 'Introduction to Programming' },
  { id: 's', name: 'STATS111', title: 'Statistics for Science' },
  { id: 'l', name: 'Intro to Logic', title: '' },
];
// A Wednesday, in week 3.
const term = { startDate: '2027-03-01', weekCount: 12, breaks: [{ label: 'Break', startDate: '2027-04-05', weeks: 1 }] };
const base: QuickAddContext = { today: '2027-03-17', time: '10:00', order: 'dmy', papers, term };
const read = (text: string, more: Partial<QuickAddContext> = {}) => readQuickAdd(text, { ...base, ...more });
const short = (text: string, more?: Partial<QuickAddContext>) => {
  const r = read(text, more);
  return [r.title, r.dueDate, r.dueTime, r.paperId, r.weight];
};

describe('quick add', () => {
  it('reads the example from the plan', () => {
    const r = read('essay due fri 5pm COMP103 20%');
    expect(r).toMatchObject({ title: 'Essay', kind: 'assignment', dueDate: '2027-03-19', dueTime: '17:00', paperId: 'c', weight: 20, repeat: null, doubts: [], notices: [] });
    expect(r.parts.map((p) => p.kind).sort()).toEqual(['date', 'paper', 'time', 'weight']);
  });

  it.each([
    ['Lab 5 for stats 111 tomorrow', ['Lab 5', '2027-03-18', null, 's', null]],
    ['read chapter 5.3 by monday', ['Read chapter 5.3', '2027-03-22', null, null, null]],
    ['5 march 2028 report', ['Report', '2028-03-05', null, null, null]],
    ['report on the 5th of april at noon', ['Report', '2027-04-05', '12:00', null, null]],
    ['test May 5 5:30pm', ['Test', '2027-05-05', '17:30', null, null]],
    ['Quiz 2027-04-01 09:30', ['Quiz', '2027-04-01', '09:30', null, null]],
    ['quiz worth 12.5% in 2 weeks', ['Quiz', '2027-03-31', null, null, 12.5]],
    ['email Sam', ['Email Sam', null, null, null, null]],
    ['intro to logic essay next week', ['Essay', '2027-03-22', null, 'l', null]],
    ['call the bank 4pm', ['Call the bank', '2027-03-17', '16:00', null, null]],
    ['call the bank 9am', ['Call the bank', '2027-03-18', '09:00', null, null]],
    ['Essay, due: Friday 19 March, 11:59pm', ['Essay', '2027-03-19', '23:59', null, null]],
    ['essay due day after tomorrow', ['Essay', '2027-03-19', null, null, null]],
    ['week 5 quiz', ['Week 5 quiz', null, null, null, null]],
    ['quiz fri week 7', ['Quiz', '2027-04-23', null, null, null]],
    ['quiz due week 6', ['Quiz', '2027-04-16', null, null, null]],
    ['march band practice', ['March band practice', null, null, null, null]],
    ['second draft', ['Second draft', null, null, null, null]],
    ['do questions 3-5', ['Do questions 3-5', null, null, null, null]],
    ['finish 3 days of notes', ['Finish 3 days of notes', null, null, null, null]],
  ])('%s', (text, expected) => expect(short(text)).toEqual(expected));

  it('keeps the whole time when a range is given', () => {
    expect(read('test fri 2-3pm')).toMatchObject({ title: 'Test', dueTime: '14:00', endTime: '15:00' });
    expect(read('test fri 11-1pm')).toMatchObject({ dueTime: '11:00', endTime: '13:00' });
    expect(read('test fri 10:00-11:30')).toMatchObject({ dueTime: '10:00', endTime: '11:30' });
  });

  it('follows the day and month order of the student, and says when it could be either', () => {
    expect(read('essay 3/4')).toMatchObject({ dueDate: '2027-04-03', doubts: [{ dueDate: '2028-03-04' }] });
    expect(read('essay 3/4', { order: 'mdy' })).toMatchObject({ dueDate: '2028-03-04', doubts: [{ dueDate: '2027-04-03' }] });
    expect(read('essay 3/4/27', { order: 'mdy' })).toMatchObject({ dueDate: '2027-03-04', notices: ['That date has passed.'] });
    // Only one way round is possible, or both are the same.
    expect(read('essay 25/4', { order: 'mdy' })).toMatchObject({ dueDate: '2027-04-25', doubts: [] });
    expect(read('essay 4/4')).toMatchObject({ dueDate: '2027-04-04', doubts: [] });
    // A weekday settles it: 4 May 2027 is a Tuesday, 5 April is a Monday.
    expect(read('essay tue 5/4')).toMatchObject({ dueDate: '2027-05-04', doubts: [] });
    expect(read('essay 31/2')).toMatchObject({ dueDate: null, title: 'Essay 31/2' });
  });

  it('knows the order from the setting, or from the device', () => {
    expect([dateOrder('dmy', 'en-US'), dateOrder('mdy', 'en-NZ'), dateOrder('auto', 'en-US'), dateOrder('auto', 'en-NZ'), dateOrder('auto', 'ja-JP')])
      .toEqual(['dmy', 'mdy', 'mdy', 'dmy', 'mdy']);
  });

  it('asks about days that can mean two things', () => {
    expect(read('essay wed')).toMatchObject({ dueDate: '2027-03-17', doubts: [{ dueDate: '2027-03-24' }] });
    expect(read('essay wed 9am')).toMatchObject({ dueDate: '2027-03-24', doubts: [{ dueDate: '2027-03-17' }] });
    expect(read('essay next fri')).toMatchObject({ dueDate: '2027-03-26', doubts: [{ dueDate: '2027-03-19' }] });
    expect(read('essay fri at 5')).toMatchObject({ dueTime: '17:00', doubts: [{ dueTime: '05:00' }] });
    expect(read('essay fri 11:59')).toMatchObject({ dueTime: '23:59', doubts: [{ dueTime: '11:59' }] });
    expect(read('essay fri midnight')).toMatchObject({ dueTime: '23:59' });
    expect(read('essay fri 05:30')).toMatchObject({ dueTime: '05:30', doubts: [] });
    expect(read('essay mon 19 march').notices[0]).toContain('does not match');
  });

  it('reads repeats', () => {
    expect(read('reading every monday')).toMatchObject({ title: 'Reading', dueDate: '2027-03-22', repeat: { every: 'week', interval: 1, days: [1], until: null } });
    expect(read('gym every tue and thu 7am')).toMatchObject({ title: 'Gym', dueDate: '2027-03-18', dueTime: '07:00', repeat: { days: [2, 4] } });
    expect(read('quiz every 2 weeks on fri until 28 may')).toMatchObject({ title: 'Quiz', dueDate: '2027-03-19', repeat: { interval: 2, days: [5], until: '2027-05-28' } });
    expect(read('budget monthly 31 march')).toMatchObject({ dueDate: '2027-03-31', repeat: { every: 'month', monthDay: 31 } });
    expect(read('vocab every weekday')).toMatchObject({ dueDate: '2027-03-17', repeat: { days: [1, 2, 3, 4, 5] } });
    expect(read('weekly quiz on fri')).toMatchObject({ title: 'Quiz', dueDate: '2027-03-19', repeat: { days: [5] } });
  });

  it('puts words back when the student says "not that"', () => {
    const first = read('sat practice for stats');
    expect(first).toMatchObject({ title: 'Practice', dueDate: '2027-03-20', paperId: 's' });
    const again = read('sat practice for stats', { ignore: new Set([keyOf(first.parts.find((p) => p.kind === 'date')!)]) });
    expect(again).toMatchObject({ title: 'Sat practice', dueDate: null, paperId: 's' });
  });

  it('does not invent a paper or a week', () => {
    expect(read('essay fri PHIL204')).toMatchObject({ paperId: null, title: 'Essay PHIL204', notices: ['PHIL204 did not match, so it stays in the name.'] });
    expect(read('quiz due week 7', { term: null }).notices[0]).toContain('Set which week it is');
    expect(read('quiz due week 30').notices).toEqual(['Your term has no week 30.']);
  });

  it('tells studying for an exam from the exam', () => {
    expect([read('study for the exam').kind, read('final exam fri').kind, read('mid-term').kind, read('buy pens').kind]).toEqual(['todo', 'exam', 'test', 'todo']);
  });

  it('is quick and calm with long or odd text', () => {
    const started = performance.now();
    for (const text of ['every mon '.repeat(200), '1'.repeat(5000), 'due '.repeat(500), '((((%%%%', '\u0001\u0001', 'mon,'.repeat(300), '9-'.repeat(400), 'a/b '.repeat(300)]) read(text);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(read('   ').title).toBe('');
  });
});

describe('papers by name', () => {
  it('forgives small differences and never guesses between two', () => {
    expect(matchPaper('comp 103', papers)?.id).toBe('c');
    expect(matchPaper('stats', papers)?.id).toBe('s');
    expect(matchPaper('stats', [...papers, { id: 's2', name: 'STATS121', title: '' }])).toBeNull();
    expect(matchPaper('MATHS103', papers)).toBeNull();
  });
  it('finds the paper in a course name from Moodle', () => {
    expect(matchCourse('COMPX103-27A (HAM)', papers)?.id).toBe('c');
    expect(matchCourse('2027 S1: Intro to Logic', papers)?.id).toBe('l');
    expect(matchCourse('Library help', papers)).toBeNull();
  });
});

describe('repeats', () => {
  const weekly = { every: 'week' as const, interval: 1, days: [1, 3], monthDay: null, until: null };
  it('steps through days, weeks and months', () => {
    expect(nextDate(weekly, '2027-03-15')).toBe('2027-03-17');
    expect(nextDate(weekly, '2027-03-17')).toBe('2027-03-22');
    expect(nextDate({ ...weekly, interval: 2 }, '2027-03-17')).toBe('2027-03-29');
    expect(nextDate({ ...weekly, until: '2027-03-20' }, '2027-03-17')).toBeNull();
    expect(firstDate(weekly, '2027-03-18')).toBe('2027-03-22');
  });
  it('comes back to the 31st after a short month', () => {
    const monthly = anchored({ every: 'month', interval: 1, days: [], monthDay: null, until: null }, '2028-01-31');
    expect(nextDate(monthly, '2028-01-31')).toBe('2028-02-29');
    expect(nextDate(monthly, '2028-02-29')).toBe('2028-03-31');
    expect(addMonths('2027-11-30', 3)).toBe('2028-02-29');
  });
  it('skips what was missed, but never back before the one ticked', () => {
    expect(nextAfterDone(weekly, '2027-03-01', '2027-03-17')).toBe('2027-03-17');
    expect(nextAfterDone(weekly, '2027-03-22', '2027-03-17')).toBe('2027-03-24');
    expect(comingDates(weekly, '2027-03-15', '2027-03-15', '2027-03-28')).toEqual(['2027-03-17', '2027-03-22', '2027-03-24']);
  });
  it('is said in words', () => {
    const say = (r: Partial<Repeat>) => describeRepeat({ ...weekly, ...r }, (d) => d);
    expect([say({}), say({ interval: 2, days: [5] }), say({ days: [1, 2, 3, 4, 5] }), say({ days: [], until: '2027-06-01' })])
      .toEqual(['Every Monday and Wednesday', 'Every 2 weeks on Friday', 'Every weekday', 'Every week until 2027-06-01']);
  });
});

describe('timetable', () => {
  const t = { ...term, id: 't' };
  const slot = { weekday: 3, startTime: '09:00', endTime: '09:50', weeks: null as number[] | null, termId: 't' };
  it('follows teaching weeks and breaks', () => {
    expect(isOn(slot, '2027-03-17', [t], null)).toBe(true);
    expect(isOn(slot, '2027-04-07', [t], null)).toBe(false); // in the break
    expect(isOn(slot, '2027-02-24', [t], null)).toBe(false); // before the term
    expect(isOn({ ...slot, weeks: [1, 2] }, '2027-03-17', [t], null)).toBe(false);
    expect(isOn({ ...slot, termId: null }, '2027-02-24', [], null)).toBe(true); // no term is set
  });
  it('finds the next class across a clock change, for someone in another country', () => {
    const zone = 'Pacific/Auckland';
    // Saturday 3 April in New York. Clocks go back in New Zealand that night.
    const now = Date.parse('2027-04-03T12:00:00Z');
    const monday = { ...slot, weekday: 1, termId: null };
    const next = nextClass([monday], now, '2027-04-04', zone, [], null)!;
    expect(next.date).toBe('2027-04-05');
    expect(new Date(next.startsAt).toISOString()).toBe('2027-04-04T21:00:00.000Z');
  });
  it('counts a class as current until it ends', () => {
    const at = (time: string) => Date.parse(`2027-03-17T${time}:00Z`);
    expect(nextClass([slot], at('09:30'), '2027-03-17', 'UTC', [t], null)?.date).toBe('2027-03-17');
    expect(nextClass([slot], at('09:50'), '2027-03-17', 'UTC', [t], null)?.date).toBe('2027-03-24');
    expect(classesOn([{ ...slot, startTime: '11:00', endTime: '12:00' }, slot], '2027-03-17', [t], null).map((c) => c.startTime)).toEqual(['09:00', '11:00']);
  });
  it('reads and writes lists of weeks', () => {
    expect(parseWeeks('1-3, 5 8')).toEqual([1, 2, 3, 5, 8]);
    expect(parseWeeks('1 - 3')).toEqual([1, 2, 3]);
    expect([parseWeeks(''), parseWeeks('x'), parseWeeks('5-2'), parseWeeks('0')]).toEqual(['every', null, null, null]);
    expect(formatWeeks([1, 2, 3, 5, 8, 9])).toBe('1-3, 5, 8-9');
  });
  it('puts clashes side by side', () => {
    const placed = lanes([{ start: 9, end: 11 }, { start: 10, end: 12 }, { start: 11, end: 13 }, { start: 14, end: 15 }]);
    expect(placed.map((p) => [p.lane, p.of])).toEqual([[0, 2], [1, 2], [0, 2], [0, 1]]);
  });
});
