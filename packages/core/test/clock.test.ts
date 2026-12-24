import { describe, expect, it } from 'vitest';
import { compareHlc, formatHlc, hlcTime, isHlc, maxHlc, nextHlc, parseHlc } from '../src/index';

describe('clock', () => {
  it('round-trips', () => {
    const parts = { ms: Date.UTC(2027, 2, 1), counter: 37, deviceId: 'abc123' };
    expect(parseHlc(formatHlc(parts))).toEqual(parts);
    expect(hlcTime(formatHlc(parts)).getTime()).toBe(parts.ms);
  });

  it('sorts as text by time, then counter, then device', () => {
    const stamps = [
      formatHlc({ ms: 5, counter: 0, deviceId: 'z' }),
      formatHlc({ ms: 40, counter: 0, deviceId: 'a' }),
      formatHlc({ ms: 40, counter: 9, deviceId: 'a' }),
      formatHlc({ ms: 40, counter: 10, deviceId: 'a' }),
      formatHlc({ ms: 40, counter: 10, deviceId: 'b' }),
      formatHlc({ ms: Date.UTC(2100, 0), counter: 0, deviceId: 'a' }),
    ];
    expect([...stamps].reverse().sort()).toEqual(stamps);
    expect(compareHlc(stamps[0]!, stamps[1]!)).toBe(-1);
    expect(compareHlc(stamps[1]!, stamps[1]!)).toBe(0);
  });

  it('always moves forward when the computer clock stands still or goes back', () => {
    let last = nextHlc(null, 'a', 1000);
    for (const now of [1000, 1000, 500, 0, 1001, 900]) {
      const next = nextHlc(last, 'a', now);
      expect(next > last).toBe(true);
      last = next;
    }
  });

  it('goes past a stamp from a device whose clock is ahead', () => {
    const theirs = formatHlc({ ms: 9_000_000, counter: 4, deviceId: 'zzz' });
    expect(nextHlc(theirs, 'a', 1000) > theirs).toBe(true);
  });

  it('borrows a millisecond when the counter is full', () => {
    const full = formatHlc({ ms: 10, counter: 36 ** 4 - 1, deviceId: 'a' });
    const next = nextHlc(full, 'a', 10);
    expect(parseHlc(next)).toEqual({ ms: 11, counter: 0, deviceId: 'a' });
    expect(next > full).toBe(true);
  });

  it('rejects things that are not stamps', () => {
    for (const bad of ['', 'x', null, 5, '000000000-0000-']) expect(isHlc(bad)).toBe(false);
    expect(() => parseHlc('nope')).toThrow();
    expect(maxHlc(null, undefined)).toBeNull();
  });
});
