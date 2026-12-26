import { describe, expect, it } from 'vitest';
import { type Answer, fetchCalendar } from '../src/calendar';

const LINK = 'https://moodle.example.ac.nz/calendar/export_execute.php?userid=1&authtoken=secret&preset_what=all&preset_time=recentupcoming';
const TEXT = 'BEGIN:VCALENDAR\r\nEND:VCALENDAR';
async function* body(text: string) {
  yield new TextEncoder().encode(text);
}
const reply = (more: Partial<Answer> & { text?: string } = {}): Answer => ({ status: 200, type: 'text/calendar; charset=utf-8', location: null, body: body(more.text ?? TEXT), ...more });

describe('a calendar link on the desktop', () => {
  it('fetches the calendar', async () => {
    const asked: string[] = [];
    expect(await fetchCalendar(LINK, async (a) => (asked.push(a), reply()))).toEqual({ ok: true, text: TEXT });
    expect(asked).toEqual([LINK]);
  });
  it('follows a few redirects, but checks each one', async () => {
    const to = (location: string) => reply({ status: 302, location });
    expect((await fetchCalendar(LINK, async (a) => (a === LINK ? to(LINK.replace('moodle.', 'www.moodle.')) : reply()))).ok).toBe(true);
    for (const bad of ['http://moodle.example.ac.nz/', 'file:///c:/x', 'https://127.0.0.1/calendar/export_execute.php']) {
      let calls = 0;
      expect((await fetchCalendar(LINK, async () => (calls++, to(bad)))).ok).toBe(false);
      expect(calls).toBe(1);
    }
    expect(await fetchCalendar(LINK, async () => to(LINK))).toEqual({ ok: false, problem: 'too_many_redirects' });
  });
  it.each([
    [{ type: 'text/html' }, 'not_calendar'], [{ text: '<html>' }, 'not_calendar'], [{ status: 404 }, 'not_found'], [{ status: 403 }, 'refused'], [{ text: TEXT + 'x'.repeat(2_000_001) }, 'too_large'],
  ])('refuses %j', async (more, problem) => expect(await fetchCalendar(LINK, async () => reply(more))).toEqual({ ok: false, problem }));
  it('refuses what is not a Moodle calendar link, without asking anyone', async () => {
    for (const bad of [null, 5, '', 'https://example.com/', 'http://localhost/calendar/export_execute.php', 'http://moodle.example.ac.nz/calendar/export_execute.php?authtoken=x']) {
      expect((await fetchCalendar(bad, () => Promise.reject(new Error('Must not be asked')))).ok).toBe(false);
    }
  });
  it('never repeats the link in what it answers', async () => {
    expect(JSON.stringify(await fetchCalendar(LINK, () => Promise.reject(new Error(LINK))))).toBe('{"ok":false,"problem":"unreachable"}');
  });
});
