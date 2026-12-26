import { type Database, listPapers, type Paper, zonedParts } from '@uninote/core';
import { keepZone } from '../clock';
import { MAX_BYTES, NotCalendarError, readCalendar } from './ics';
import { type ImportResult, importEvents } from './import';

/**
 * The student's calendar link. It holds a secret, so it stays in this device's own storage, which never syncs,
 * and is only ever sent to our Worker, in the body of a request. The desktop app sends it to the Moodle itself instead.
 */
export interface SavedLink {
  link: string;
  /** When it last worked. */
  checkedAt: number | null;
  /** What went wrong the last time, as a sentence. */
  problem: string | null;
  /** Course names that still need a paper. */
  courses: string[];
}

const AREA = 'calendar';
let state: SavedLink | null | undefined;
const listeners = new Set<() => void>();
const set = (next: SavedLink | null) => {
  state = next;
  for (const l of listeners) l();
};
export const linkStore = {
  /** Undefined until it has been read. */
  get: () => state,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  load: async (db: Database) => {
    if (state === undefined) set((await db.local.get<SavedLink>(AREA, 'link')) ?? null);
    return state!;
  },
};
async function save(db: Database, next: SavedLink | null) {
  if (next) await db.local.set(AREA, 'link', next);
  else await db.local.remove(AREA, 'link');
  set(next);
}
/** How often a link was removed, so that one being read at the time is not saved again. */
let removed = 0;
export const forgetLink = (db: Database) => {
  removed++;
  return save(db, null);
};
export const setCourses = async (db: Database, courses: string[]) => state && save(db, { ...state, courses });

/** A sentence about why it failed. `lasting` means trying the same link again will not help. */
export class LinkError extends Error {
  readonly lasting: boolean;
  constructor(message: string, lasting = false) {
    super(message);
    this.lasting = lasting;
  }
}

const NOT_A_LINK = 'That is not a Moodle calendar link. It starts with https and has “export_execute.php” in it.';
const PROBLEMS: Record<string, [string, boolean?]> = {
  bad_link: [NOT_A_LINK, true],
  not_moodle: [NOT_A_LINK, true],
  blocked: ['UniNote cannot open that address. Only public Moodle sites work.', true],
  not_found: ['Your Moodle has no calendar at that link. Copy the link again.', true],
  refused: ['Your Moodle did not accept the link. Copy a new one from Moodle.', true],
  not_calendar: ['The link did not give a calendar. It may have run out, so copy a new one from Moodle.', true],
  too_large: ['That calendar is too large. In Moodle, choose a shorter time and copy the new link.', true],
  too_many: ['That is a lot of tries. Wait a minute, then try again.'],
  timeout: ['Your Moodle took too long to answer. Try again later.'],
  unreachable: ['Your Moodle could not be reached. It may be down, so try again later.'],
  too_many_redirects: ['Your Moodle kept sending us somewhere else. Try again later.'],
};

/** The site a link leads to, which is safe to show. Null when it is not a Moodle calendar link. */
export function siteOf(link: string): string | null {
  try {
    const url = new URL(link.trim().replace(/^webcals?:/i, 'https:'));
    return url.protocol === 'https:' && url.pathname.endsWith('/calendar/export_execute.php') && url.searchParams.has('authtoken') ? url.hostname : null;
  } catch {
    return null;
  }
}

async function download(link: string): Promise<string> {
  const desktop = globalThis.window?.uninote;
  if (desktop) {
    if (!navigator.onLine) throw new LinkError(OFFLINE);
    const answer = await desktop.calendar(link.trim());
    if (answer.ok) return answer.text;
    throw problemWith(answer.problem);
  }
  let response: Response;
  try {
    response = await fetch('/api/ics', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-UniNote': '1' }, body: JSON.stringify({ link: link.trim() }) });
  } catch {
    throw new LinkError(OFFLINE);
  }
  if (response.ok && response.headers.get('content-type')?.startsWith('text/calendar')) return response.text();
  const { error } = (await response.json().catch(() => ({}))) as { error?: string };
  throw problemWith(error);
}
const OFFLINE = 'You are offline. Everything already here still works.';
function problemWith(problem = ''): LinkError {
  const [text, lasting] = PROBLEMS[problem] ?? ['Calendar links are not working right now. You can add a calendar file instead.'];
  return new LinkError(text, lasting);
}

async function take(db: Database, text: string, feed: string): Promise<{ result: ImportResult; notes: string[] }> {
  const zone = await keepZone(db);
  let calendar;
  try {
    calendar = readCalendar(text, zone);
  } catch (error) {
    if (error instanceof NotCalendarError) throw new LinkError('That is not a calendar file.', true);
    throw error;
  }
  const papers: Paper[] = await listPapers(db);
  const result = await importEvents(db, calendar.events, {
    feed, papers, source: feed || /PRODID:.*moodle/i.test(text) ? 'moodle' : 'timetable', today: zonedParts(Date.now(), zone).date,
  });
  const notes = [
    result.past && `${result.past} already over, so left out.`,
    result.kept && `${result.kept} changed in the calendar, but you had changed ${result.kept === 1 ? 'it' : 'them'} here. Yours stayed.`,
    result.missing && `${result.missing} no longer in the calendar. ${result.missing === 1 ? 'It is' : 'They are'} marked, not deleted.`,
    calendar.skipped && `${calendar.skipped} could not be read.`,
    calendar.partRepeats && `${calendar.partRepeats} repeat in a way UniNote cannot follow, so only the first date is here.`,
    calendar.unknownZones.length && `Some times use a time zone UniNote does not know (${calendar.unknownZones.join(', ')}). Check them.`,
    calendar.cut && 'The calendar is very long, so the end was left out.',
  ].filter((n) => typeof n === 'string');
  return { result, notes };
}

/** Reads a calendar file from the device. Works offline. */
export async function importFile(db: Database, file: Blob) {
  if (file.size > MAX_BYTES) throw new LinkError('That file is too large. The most is 2 MB.', true);
  return take(db, await file.text(), '');
}

let running: Promise<{ result: ImportResult; notes: string[] }> | null = null;

/**
 * Fetches the link and brings it in. `ready` runs first: when signed in it syncs, so that ticks made on another
 * device are here before anything is added.
 */
export function refreshLink(db: Database, link: string, ready: () => Promise<unknown>) {
  running ??= (async () => {
    const before = removed;
    const stillWanted = () => {
      if (removed !== before) throw new LinkError('The link was removed.');
    };
    try {
      const site = siteOf(link);
      if (!site) throw new LinkError(NOT_A_LINK, true);
      const text = await download(link);
      await Promise.race([ready().catch(() => undefined), new Promise((done) => setTimeout(done, 15_000))]);
      stillWanted();
      const taken = await take(db, text, site);
      stillWanted();
      await save(db, { link, checkedAt: Date.now(), problem: null, courses: taken.result.courses });
      return taken;
    } catch (error) {
      const known = error instanceof LinkError ? error : new LinkError('The calendar could not be added. Try again.');
      if (state?.link === link) await save(db, { ...state, problem: known.message });
      throw known;
    } finally {
      running = null;
    }
  })();
  return running;
}
