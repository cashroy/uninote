import type { DesktopCalendarResult } from '@uninote/core';
import { checkLink } from '../../worker/src/ics/guard';

/**
 * Fetches a Moodle calendar link straight from the student's own computer, so it passes no server of ours. The link
 * holds a secret: it is never logged, kept, or put in an error. The same rules decide what a link may be as in the
 * Worker, and only something that says it is a calendar comes back.
 */
const MAX_BYTES = 2_000_000;
const MAX_REDIRECTS = 3;
const TIME_LIMIT = 15_000;

export interface Answer {
  status: number;
  type: string;
  location: string | null;
  body: AsyncIterable<Uint8Array>;
}
/** One request, with no cookies, that does not follow redirects. */
export type Get = (address: string, signal: AbortSignal) => Promise<Answer>;

/** `trusted` is the address of a pretend Moodle, for tests of a development build. */
export async function fetchCalendar(link: unknown, get: Get, trusted?: string): Promise<DesktopCalendarResult> {
  const signal = AbortSignal.timeout(TIME_LIMIT);
  const refuse = (problem: string): DesktopCalendarResult => ({ ok: false, problem });
  try {
    let next = link;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const url = trusted && typeof next === 'string' && next.startsWith(`${trusted}/`) ? new URL(next) : checkLink(next);
      if (typeof url === 'string') return refuse(url);
      const answer = await get(url.href, signal);
      if ([301, 302, 303, 307, 308].includes(answer.status) && answer.location) {
        next = new URL(answer.location, url).href;
        continue;
      }
      if (answer.status === 404 || answer.status === 410) return refuse('not_found');
      if (answer.status !== 200) return refuse('refused');
      if (!/^text\/calendar\b/i.test(answer.type)) return refuse('not_calendar');
      const parts: Uint8Array[] = [];
      let size = 0;
      for await (const part of answer.body) {
        size += part.length;
        if (size > MAX_BYTES) return refuse('too_large');
        parts.push(part);
      }
      const text = Buffer.concat(parts).toString('utf8');
      return /^\ufeff?\s*BEGIN:VCALENDAR\s/i.test(text.slice(0, 200)) ? { ok: true, text } : refuse('not_calendar');
    }
    return refuse('too_many_redirects');
  } catch {
    return refuse(signal.aborted ? 'timeout' : 'unreachable');
  }
}
