import { type Context, Hono } from 'hono';
import { sameSiteOnly } from '../auth';
import type { App } from '../env';
import { checkLink, isPublicAddress, type LinkProblem } from './guard';
import { Allowance } from './limit';

/**
 * Fetches a student's Moodle calendar, because browsers may not read it from another site. Served under /api/ics.
 *
 * The link holds a secret that opens the student's calendar. It arrives in the body, never in an address, and is
 * never logged, stored, or put in an error. Nothing about the answer is kept either.
 */
export type IcsProblem =
  | LinkProblem | 'wrong_origin' | 'too_many' | 'not_found' | 'refused' | 'unreachable' | 'timeout' | 'too_large' | 'not_calendar' | 'too_many_redirects';

const MAX_BYTES = 2_000_000;
const MAX_REDIRECTS = 3;
const TIME_LIMIT = 10_000;

const STATUS: Record<IcsProblem, 400 | 403 | 413 | 422 | 429 | 502 | 504> = {
  bad_link: 400, not_moodle: 400, blocked: 400, wrong_origin: 403, too_many: 429, not_found: 422, refused: 422, not_calendar: 422,
  too_large: 413, unreachable: 502, too_many_redirects: 502, timeout: 504,
};

class Refused extends Error {
  readonly problem: IcsProblem;
  constructor(problem: IcsProblem) {
    super(problem);
    this.problem = problem;
  }
}

/** Asks DNS where a name leads, and refuses if any answer is not on the public internet, or if there is none. */
async function checkHost(host: string, signal: AbortSignal): Promise<void> {
  // Not `redirect: 'error'`: Workers do not have it, and throw. A redirect is not `ok`, so it is refused all the same.
  const answers = await Promise.all(['A', 'AAAA'].map(async (type) => {
    const response = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`, {
      headers: { Accept: 'application/dns-json' }, signal, redirect: 'manual',
    });
    if (!response.ok) throw new Refused('unreachable');
    const { Answer = [] } = (await response.json()) as { Answer?: { type: number; data: string }[] };
    return Answer.filter((a) => a.type === 1 || a.type === 28).map((a) => a.data);
  }));
  const found = answers.flat();
  if (!found.length) throw new Refused('unreachable');
  if (!found.every(isPublicAddress)) throw new Refused('blocked');
}

/** Reads at most `MAX_BYTES`, counted after decompression, whatever the headers say. */
async function readCapped(response: Response): Promise<Uint8Array> {
  if (Number(response.headers.get('content-length') ?? 0) > MAX_BYTES) throw new Refused('too_large');
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = (response.body as ReadableStream<Uint8Array> | null)?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BYTES) throw new Refused('too_large');
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.length;
  }
  return all;
}

async function fetchCalendar(link: unknown, own: string, signal: AbortSignal): Promise<Uint8Array> {
  let next: unknown = link;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const url = checkLink(next, own);
    if (typeof url === 'string') throw new Refused(url);
    await checkHost(url.hostname, signal);
    // Redirects are followed by hand, so that each address passes the same checks as the first.
    const response = await fetch(url, {
      redirect: 'manual', signal, cache: 'no-store', headers: { Accept: 'text/calendar', 'User-Agent': 'UniNote calendar' },
    });
    const location = response.headers.get('location');
    if ([301, 302, 303, 307, 308].includes(response.status) && location) {
      await response.body?.cancel();
      try {
        next = new URL(location, url).href;
      } catch {
        throw new Refused('bad_link');
      }
      continue;
    }
    const isCalendar = /^text\/calendar\b/i.test(response.headers.get('content-type') ?? '');
    if (!response.ok || !isCalendar) {
      await response.body?.cancel();
      throw new Refused(response.status === 404 || response.status === 410 ? 'not_found' : !response.ok ? 'refused' : 'not_calendar');
    }
    const bytes = await readCapped(response);
    if (!/^\ufeff?\s*BEGIN:VCALENDAR\s/i.test(new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes.subarray(0, 200)))) throw new Refused('not_calendar');
    return bytes;
  }
  throw new Refused('too_many_redirects');
}

const allowance = new Allowance({ each: 10, all: 300, seconds: 60 });

async function mayAsk(c: Context<App>): Promise<boolean> {
  const who = c.req.header('CF-Connecting-IP') ?? 'local';
  if (!allowance.take(who)) return false;
  return c.env.ICS_LIMIT ? (await c.env.ICS_LIMIT.limit({ key: who })).success : true;
}

export const ics = new Hono<App>();

ics.post('/', async (c) => {
  const refuse = (problem: IcsProblem) => c.json({ error: problem }, STATUS[problem]);
  c.header('Referrer-Policy', 'no-referrer');
  if (!sameSiteOnly(c)) return refuse('wrong_origin');
  if (!(await mayAsk(c))) return refuse('too_many');
  if (Number(c.req.header('Content-Length') ?? 0) > 4000) return refuse('bad_link');
  const signal = AbortSignal.timeout(TIME_LIMIT);
  try {
    const body = await c.req.text();
    let link: unknown;
    try {
      link = body.length <= 4000 ? (JSON.parse(body) as { link?: unknown } | null)?.link : undefined;
    } catch {
      return refuse('bad_link');
    }
    const calendar = await fetchCalendar(link, new URL(c.env.PUBLIC_ORIGIN ?? c.req.url).hostname, signal);
    return c.body(calendar as Uint8Array<ArrayBuffer>, 200, { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'attachment; filename="calendar.ics"' });
  } catch (error) {
    // Nothing is logged or passed on: the message of a failed fetch can hold the whole address.
    return refuse(error instanceof Refused ? error.problem : signal.aborted ? 'timeout' : 'unreachable');
  }
});
