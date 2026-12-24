import { describe, expect, it } from 'vitest';
import { dueInstant, instantOf, isZone, zonedParts } from '../src/index';

const iso = (at: number) => new Date(at).toISOString();

describe('time zones', () => {
  it('keeps a 9 am class at 9 am when the clocks change', () => {
    // New Zealand leaves daylight saving on 4 April 2027, and London enters it on 28 March.
    expect(iso(instantOf('2027-03-29', '09:00', 'Pacific/Auckland'))).toBe('2027-03-28T20:00:00.000Z');
    expect(iso(instantOf('2027-04-05', '09:00', 'Pacific/Auckland'))).toBe('2027-04-04T21:00:00.000Z');
    expect(iso(instantOf('2027-03-27', '09:00', 'Europe/London'))).toBe('2027-03-27T09:00:00.000Z');
    expect(iso(instantOf('2027-03-29', '09:00', 'Europe/London'))).toBe('2027-03-29T08:00:00.000Z');
  });
  it('handles a time that happens twice, and one that never happens', () => {
    expect(iso(instantOf('2027-04-04', '02:30', 'Pacific/Auckland'))).toBe('2027-04-03T13:30:00.000Z');
    const never = instantOf('2027-03-14', '02:30', 'America/New_York');
    expect(zonedParts(never, 'America/New_York')).toEqual({ date: '2027-03-14', time: '03:30' });
  });
  it('goes there and back through a whole year in awkward zones', () => {
    for (const zone of ['Pacific/Auckland', 'America/New_York', 'Asia/Kolkata', 'Australia/Lord_Howe', 'Pacific/Chatham', 'America/St_Johns', 'Africa/Casablanca', 'UTC']) {
      for (let at = Date.UTC(2027, 0, 1); at < Date.UTC(2028, 0, 1); at += 5 * 3_600_000) {
        const { date, time } = zonedParts(at, zone);
        const back = instantOf(date, time, zone);
        // Different only in the hour that happens twice.
        if (back !== at) expect(zonedParts(back, zone)).toEqual({ date, time });
      }
    }
  });
  it('counts a day with no time to its end, even a short or long day', () => {
    expect(dueInstant('2027-04-04', null, 'Pacific/Auckland') - instantOf('2027-04-04', '00:00', 'Pacific/Auckland')).toBe(25 * 3_600_000);
    expect(dueInstant('2027-03-14', null, 'America/New_York') - instantOf('2027-03-14', '00:00', 'America/New_York')).toBe(23 * 3_600_000);
  });
  it('knows a real zone', () => {
    expect([isZone('Pacific/Auckland'), isZone('Mars/Base'), isZone('')]).toEqual([true, false, false]);
  });
});
