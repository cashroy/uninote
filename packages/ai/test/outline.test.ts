import { describe, expect, it } from 'vitest';
import { checkOutline, findDates, findTime, outlineSchema, readOutline } from '../src';

const context = { today: '2027-02-20', termStart: '2027-03-01', dayFirst: true };
const page = (text: string) => [{ itemId: 'o', page: 2, text }];
const brief = (text: string, c = context) => readOutline(page(text), c).map((a) => [a.title, a.kind, a.weight, a.date, a.time]);

describe('dates in an outline', () => {
  const dates = (text: string, c = context) => findDates(text, c).map((d) => d.date);
  it('reads the usual ways to write one', () => {
    expect(dates('12 March 2027, March 12, 2027, 12th of Mar 2027, 2027-03-12, 12/03/2027, 12.3.27, Fri 12 Mar')).toEqual(Array(7).fill('2027-03-12'));
  });
  it('puts a date without a year in the right one', () => {
    expect(dates('5 March and 10 June')).toEqual(['2027-03-05', '2027-06-10']);
    expect(dates('Due 20 January', { ...context, today: '2027-09-20', termStart: '2027-09-13' })).toEqual(['2028-01-20']);
  });
  it('follows the student’s order for 03/04, and says when it could be either', () => {
    expect(dates('03/04/2027')).toEqual(['2027-04-03']);
    expect(dates('03/04/2027', { ...context, dayFirst: false })).toEqual(['2027-03-04']);
    expect(dates('03/25/2027')).toEqual(['2027-03-25']);
    expect(findDates('03/04/2027 25/03/2027', context).map((d) => d.either)).toEqual([true, false]);
  });
  it('does not see dates in other numbers', () => {
    expect(dates('31 February 2027, 3/4 of the class, 1.5.2, room 12.04, may 5% of you, march on')).toEqual([]);
  });
  it('reads times', () => {
    expect(['5pm', '11:59 p.m.', '9.30am', '17:00', 'noon', '12 am'].map(findTime)).toEqual(['17:00', '23:59', '09:30', '17:00', '12:00', '00:00']);
    expect(findTime('Week 5')).toBeNull();
  });
});

describe('reading an outline without AI', () => {
  it('reads one assessment on each line', () => {
    expect(brief('Assessment\nAssignment 1: Sorting   15%   Fri 12 March, 5pm\nMid-term test 25% 14 April 2027\nFinal exam (3 hours) 50%\nLabs 10%')).toEqual([
      ['Assignment 1: Sorting', 'assignment', 15, '2027-03-12', '17:00'],
      ['Mid-term test', 'test', 25, '2027-04-14', null],
      ['Final exam (3 hours', 'exam', 50, null, null],
      ['Labs', 'other', 10, null, null],
    ].map((r) => (r[0] === 'Final exam (3 hours' ? ['Final exam (3 hours)', ...r.slice(1)] : r)));
  });
  it('reads a table whose cells came out on lines of their own', () => {
    expect(brief('Essay\n30%\n26 March 2027\nQuiz 1\n5%\n2 April 2027')).toEqual([['Essay', 'assignment', 30, '2027-03-26', null], ['Quiz 1', 'test', 5, '2027-04-02', null]]);
  });
  it('joins a weight from the table with the date from the calendar', () => {
    expect(brief('Test 1 20%\nTest 2 20%\nCalendar\nTest 1 Thursday 25 March 6:30 pm')).toEqual([['Test 1', 'test', 20, '2027-03-25', '18:30'], ['Test 2', 'test', 20, null, null]]);
  });
  it('leaves out rules, penalties and grade tables', () => {
    expect(brief('You must achieve at least 40% in the exam to pass.\nLate assignments lose 10% per day.\nA+ 90 - 100%\nTotal 100%\nAttend 80% of labs or more.\nWe meet on 5 March.')).toEqual([]);
  });
  it('says what it was unsure of, and where each came from', () => {
    const [one] = readOutline(page('Assignment 1 10% 03/04/2027'), context);
    expect(one).toMatchObject({ itemId: 'o', page: 2, quote: 'Assignment 1 10% 03/04/2027', check: { date: 'day-or-month' } });
    expect(readOutline(page('Assignment 1 10% 3 April'), context)[0]!.check).toEqual({ date: 'year-guessed' });
  });
  it('is quick with a page made to be slow', () => {
    const started = performance.now();
    readOutline(page(`${'assignment 1 '.repeat(20_000)}\n${'9'.repeat(50_000)}\n${'test\n'.repeat(5000)}`), context);
    expect(performance.now() - started).toBeLessThan(3000);
  });
});

describe('checking what an AI found', () => {
  const text = 'Assignment 1 is worth 15% and is due on 12 March 2027 at 5pm.\nThe final exam is worth 60%.';
  const raw = (over: object) => outlineSchema.parse({ assessments: [{ title: 'Assignment 1', kind: 'assignment', weight: '15%', date: '2027-03-12', time: '17:00', week: '', source: 'S1', quote: 'Assignment 1 is worth 15%', ...over }] });
  it('has nothing to say when all of it is in the outline', () => {
    expect(checkOutline(raw({}), page(text), context)[0]).toMatchObject({ weight: 15, date: '2027-03-12', time: '17:00', week: null, page: 2, quote: 'Assignment 1 is worth 15%', check: {} });
  });
  it('marks a date, a weight or a line that is not there', () => {
    expect(checkOutline(raw({ date: '2027-03-19' }), page(text), context)[0]!.check).toEqual({ date: 'not-in-outline' });
    expect(checkOutline(raw({ weight: 20 }), page(text), context)[0]!.check).toEqual({ weight: 'not-in-outline' });
    expect(checkOutline(raw({ quote: 'The essay is worth a lot of marks' }), page(text), context)[0]).toMatchObject({ quote: '', check: { source: 'not-in-outline' } });
    expect(checkOutline(raw({ date: '2027-04-03' }), page(`${text} Test on 03/04/2027`), { ...context, dayFirst: false })[0]!.check).toEqual({ date: 'day-or-month' });
  });
  it('drops values that cannot be right', () => {
    expect(checkOutline(raw({ weight: 900, date: '2027-02-31', time: '25:00', week: 99, kind: 'party' }), page(text), context)[0]).toMatchObject({ weight: null, date: null, time: null, week: null, kind: 'assignment' });
    expect(checkOutline(raw({ date: '2047-03-12' }), page(text), context)[0]!.date).toBeNull();
  });
});
