import { describe, expect, it } from 'vitest';
import { letterFor, needed, scaleProblem, SCALES, showMark, showNeed, standing } from './sums';

let n = 0;
const work = (weight: number, score: number | null = null, outOf = 100) => ({ id: `a${n++}`, weight, score, outOf });

describe('grade sums', () => {
  it('answers "what do I need on the exam"', () => {
    const now = standing([work(20, 16, 20), work(30, 60), work(50)]);
    expect(now).toMatchObject({ listed: 100, marked: 50, earned: 34, average: 68, open: 50, unlisted: 0, lowest: 34, highest: 84 });
    expect(needed(50, now)).toEqual({ state: 'possible', average: 32 });
    expect(needed(34, now)).toEqual({ state: 'reached' });
    expect(needed(85, now)).toEqual({ state: 'out-of-reach', best: 84 });
    expect(needed(84, now)).toEqual({ state: 'possible', average: 100 });
  });
  it('is honest when weights are missing or too many', () => {
    const some = standing([work(20, 50), work(30)]);
    expect(some).toMatchObject({ listed: 50, unlisted: 50, open: 80, highest: 90 });
    expect(needed(50, some)).toEqual({ state: 'possible', average: 50 });
    const many = standing([work(80, 90), work(40)]);
    expect(many).toMatchObject({ lowest: null, highest: null, average: 90 });
    expect(needed(50, many)).toEqual({ state: 'unknown' });
  });
  it('does not trip over sums that are not exact', () => {
    const thirds = standing([work(33.3, 100), work(33.3, 100), work(33.4, 100)]);
    expect(thirds.unlisted).toBe(0);
    expect(needed(100, thirds)).toEqual({ state: 'reached' });
    expect(standing([work(0.1), work(0.2), work(99.7)]).highest).toBeCloseTo(100);
  });
  it('says so when it is over, and copes with nothing', () => {
    expect(needed(50, standing([work(100, 49)]))).toEqual({ state: 'missed', final: 49 });
    expect(standing([])).toMatchObject({ average: null, earned: 0, open: 100 });
    expect(standing([work(0, 100), work(10, 5, 0)])).toMatchObject({ marked: 0, listed: 10 });
    expect(standing([work(10, 11, 10)]).earned).toBeCloseTo(11); // bonus marks
  });
  it('lets guesses stand in for marks, but never over real ones', () => {
    const [done, essay, exam] = [work(20, 50), work(30), work(50)];
    const now = standing([done, essay, exam], new Map([[essay.id, 80], [done.id, 100]]));
    expect(now.earned).toBe(34);
    expect(needed(50, now)).toEqual({ state: 'possible', average: 32 });
  });
  it('never rounds a mark over a boundary, or a target under it', () => {
    const scale = SCALES[0]!.bands;
    expect([letterFor(89.96, scale), showMark(89.96)]).toEqual(['A', '89.9%']);
    expect([letterFor(90, scale), letterFor(0, scale), letterFor(50, [])]).toEqual(['A+', 'E', null]);
    expect([showNeed(66.61), showNeed(66.6), showMark(70), showNeed(32)]).toEqual(['66.7%', '66.6%', '70%', '32%']);
  });
  it('checks a scale the student wrote', () => {
    for (const s of SCALES) expect(scaleProblem(s.bands)).toBeNull();
    expect(scaleProblem([{ letter: 'A', min: 80 }, { letter: 'B', min: 80 }])).toContain('same mark');
    expect(scaleProblem([{ letter: 'A', min: 80 }, { letter: 'a', min: 70 }])).toContain('twice');
    expect(scaleProblem([{ letter: ' ', min: 80 }])).toContain('needs a grade');
    expect(scaleProblem([{ letter: 'A', min: 120 }])).toContain('0 to 100');
  });
});
