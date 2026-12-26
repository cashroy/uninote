import type { MoodleCourse, MoodleFile, MoodleProblem } from '@uninote/core';

/**
 * Reads courses and files out of a Moodle that the student has signed in to. It knows nothing about windows, so it
 * can be tested against made-up pages. Everything a site sends is untrusted: names are only ever text, and no request
 * leaves the site the student chose.
 */

export class MoodleError extends Error {
  readonly problem: MoodleProblem;
  constructor(problem: MoodleProblem) {
    super(problem);
    this.problem = problem;
  }
}

export interface Site {
  /** Where Moodle lives, such as `https://learn.example.ac.nz/moodle`, without a slash at the end. */
  root: string;
  /** Moodle asks for this with each request from its own pages. It ends with the sign-in. */
  key: string;
}

/** The address to open first. People paste all sorts: a bare name, a course, the calendar. */
export function readAddress(text: unknown, trusted?: string): URL | null {
  if (typeof text !== 'string' || text.length > 500) return null;
  const typed = text.trim();
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`);
    if (trusted && url.origin === trusted) return url;
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !url.hostname.includes('.') || /^[\d.]+$|^\[/.test(url.hostname)) return null;
    // Whatever else was in it, such as a token, is not needed.
    url.search = '';
    url.hash = '';
    return url;
  } catch {
    return null;
  }
}

/**
 * Every Moodle page starts with its settings. `page` is what the window found: the text of that script, and the classes
 * on the page, which say whether anyone is signed in. Null when this is not Moodle, or nobody is.
 */
export function readSite(page: unknown, at: string): Site | null {
  const { config, classes } = (page ?? {}) as Record<string, unknown>;
  if (typeof config !== 'string' || typeof classes !== 'string' || /\bnotloggedin\b/.test(classes) || /\bpath-login\b/.test(classes)) return null;
  const root = /"wwwroot"\s*:\s*"([^"]{1,500})"/.exec(config)?.[1]?.replaceAll('\\/', '/').replace(/\/+$/, '');
  const key = /"sesskey"\s*:\s*"(\w{1,64})"/.exec(config)?.[1];
  try {
    // A page may say anything about itself, so it only counts for the site it came from.
    return root && key && new URL(root).origin === new URL(at).origin ? { root, key } : null;
  } catch {
    return null;
  }
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ' };
const decode = (text: string) =>
  text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w{2,6}));/gi, (whole, dec?: string, hex?: string, name?: string) => {
    const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : 0;
    if (code) return code <= 0x10ffff ? String.fromCodePoint(code) : '';
    return ENTITIES[name?.toLowerCase() ?? ''] ?? whole;
  });
const plain = (html: string) => decode(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
const attribute = (tag: string, name: string) => {
  const found = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag);
  return found ? decode(found[1] ?? found[2] ?? '') : null;
};

interface Link {
  href: URL;
  text: string;
  section: string;
}

/** Links on a page, each with the heading above it. */
export function readLinks(html: string, base: string): Link[] {
  const links: Link[] = [];
  const clean = html.replace(/<(script|style|template)\b[\s\S]*?<\/\1>/gi, '').replace(/<!--[\s\S]*?-->/g, '');
  // Words that Moodle hides from the eye, such as "File" after each name.
  const shown = clean.replace(/<span[^>]*\b(?:accesshide|sr-only|visually-hidden)\b[^>]*>[^<]*<\/span>/gi, '');
  let section = '';
  for (const [whole, , , heading] of shown.matchAll(/<(a)\b[^>]*>[\s\S]*?<\/a>|<(h[2-4])\b[^>]*>([\s\S]*?)<\/h[2-4]>/gi)) {
    if (heading !== undefined) {
      // A name with a link in it is a heading too, so look for links inside as well.
      if (/sectionname|section-title|section_name/i.test(whole)) section = plain(heading);
      continue;
    }
    const tag = /^<a\b[^>]*>/i.exec(whole)![0];
    const href = attribute(tag, 'href');
    if (!href) continue;
    try {
      const url = new URL(href, base);
      const name = /<span[^>]*\binstancename\b[^>]*>([\s\S]*?)<\/span>/i.exec(whole)?.[1];
      links.push({ href: url, text: plain(name ?? whole), section });
    } catch {
      // Not an address.
    }
  }
  return links;
}

/** A name that is safe as a file on any computer. */
export function safeName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const clean = name.replace(/[<>:"/\\|?*\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '');
  const cut = clean.length > 150 ? clean.slice(0, 120) + (/\.\w{1,8}$/.exec(clean)?.[0] ?? '') : clean;
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(cut) ? `_${cut}` : cut || 'File';
}

function nameOf(response: Response): string {
  const said = response.headers.get('content-disposition') ?? '';
  const starred = /filename\*\s*=\s*utf-8''([^;]+)/i.exec(said)?.[1];
  const quoted = /filename\s*=\s*(?:"([^"]+)"|([^;]+))/i.exec(said);
  try {
    if (starred) return safeName(decodeURIComponent(starred));
  } catch {
    // Badly written, so use one of the others.
  }
  if (quoted) return safeName(quoted[1] ?? quoted[2]!);
  const last = new URL(response.url).pathname.split('/').at(-1) ?? '';
  try {
    return safeName(decodeURIComponent(last));
  } catch {
    return safeName(last);
  }
}

const MAX_PAGE = 8_000_000;
export const MAX_FILE = 500_000_000;
/** Pages of one course that are opened to find its files. */
const MAX_PAGES = 40;

export class MoodleReader {
  private readonly site: Site;
  private readonly send: (address: string, init?: RequestInit) => Promise<Response>;
  private readonly pause: number;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly known = new Map<string, string>();
  private readonly courseIds = new Set<string>();

  /** `send` must carry the student's sign-in. One request goes at a time, with a pause after each. */
  constructor(site: Site, send: (address: string, init?: RequestInit) => Promise<Response>, pause = 600) {
    this.site = site;
    this.send = send;
    this.pause = pause;
  }

  private within = (address: string) => address === this.site.root || address.startsWith(`${this.site.root}/`);

  private ask(address: string, init?: RequestInit): Promise<Response> {
    const turn = this.queue.then(async () => {
      if (!this.within(address)) throw new MoodleError('failed');
      let response: Response;
      try {
        response = await this.send(address, init);
      } catch {
        throw new MoodleError('offline');
      }
      // Sent somewhere else, which is nearly always to sign in again.
      if (!this.within(response.url || address) || /\/login\//.test(new URL(response.url || address).pathname)) throw new MoodleError('signed-out');
      if (response.status === 429 || response.status === 503) throw new MoodleError('busy');
      if (!response.ok) throw new MoodleError(response.status === 403 ? 'signed-out' : 'failed');
      return response;
    });
    this.queue = turn.catch(() => undefined).then(() => new Promise((done) => setTimeout(done, this.pause)));
    return turn;
  }

  private async page(place: string, init?: RequestInit): Promise<string> {
    const response = await this.ask(`${this.site.root}${place}`, init);
    if (Number(response.headers.get('content-length') ?? 0) > MAX_PAGE) throw new MoodleError('failed');
    return (await response.text()).slice(0, MAX_PAGE);
  }

  private take(courses: MoodleCourse[]): MoodleCourse[] {
    const seen = new Map(courses.filter((c) => /^\d{1,12}$/.test(c.id) && c.id !== '1' && c.name).map((c) => [c.id, { id: c.id, name: c.name.slice(0, 200) }]));
    for (const id of seen.keys()) this.courseIds.add(id);
    return [...seen.values()];
  }

  async courses(): Promise<MoodleCourse[]> {
    const method = 'core_course_get_enrolled_courses_by_timeline_classification';
    const text = await this.page(`/lib/ajax/service.php?sesskey=${this.site.key}&info=${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([{ index: 0, methodname: method, args: { offset: 0, limit: 0, classification: 'all', sort: 'fullname' } }]),
    });
    let answer: { error?: unknown; data?: { courses?: unknown }; exception?: { errorcode?: unknown } } | undefined;
    try {
      const all = JSON.parse(text) as unknown;
      answer = (Array.isArray(all) ? all[0] : all) as typeof answer;
    } catch {
      answer = undefined;
    }
    if (/login|sesskey/i.test(String(answer?.exception?.errorcode ?? ''))) throw new MoodleError('signed-out');
    const list = answer?.data?.courses;
    if (Array.isArray(list)) {
      return this.take(list.map((c: Record<string, unknown> | null) => ({ id: String(c?.id), name: plain(String(c?.fullname ?? c?.shortname ?? '')) })));
    }
    // Older sites do not have that, but they list the courses on the student's own page.
    const links = readLinks(await this.page('/my/'), `${this.site.root}/my/`);
    return this.take(links.filter((l) => this.isPage(l.href, '/course/view.php')).map((l) => ({ id: l.href.searchParams.get('id') ?? '', name: l.text })));
  }

  private isPage = (url: URL, place: string) => url.href.startsWith(`${this.site.root}${place}`);

  async files(courseId: string): Promise<MoodleFile[]> {
    if (!this.courseIds.has(courseId)) throw new MoodleError('failed');
    const found = new Map<string, MoodleFile>();
    const folders = new Map<string, Link>();
    const waiting = [`/course/view.php?id=${courseId}`];
    const opened = new Set(waiting);
    let pages = 0;
    const add = (id: string, address: string, name: string, section: string) => {
      const had = found.get(id);
      // The list down the side has the same links, but not the headings.
      if (had && (had.section || !section)) return;
      this.known.set(id, address);
      found.set(id, { id, name: name.slice(0, 200) || 'File', section: section.slice(0, 200) });
    };
    while (waiting.length && pages < MAX_PAGES) {
      const place = waiting.shift()!;
      pages++;
      for (const link of readLinks(await this.page(place), `${this.site.root}${place}`)) {
        const id = link.href.searchParams.get('id') ?? '';
        const numbered = /^\d{1,12}$/.test(id);
        if (numbered && this.isPage(link.href, '/mod/resource/view.php')) add(`r${id}`, `${this.site.root}/mod/resource/view.php?id=${id}&redirect=1`, link.text, link.section);
        else if (numbered && this.isPage(link.href, '/mod/folder/view.php') && !folders.get(id)?.section) folders.set(id, link);
        else {
          // Some courses show one week at a time.
          const week = link.href.searchParams.get('section');
          const next = this.isPage(link.href, '/course/view.php') && id === courseId && /^\d{1,3}$/.test(week ?? '') ? `/course/view.php?id=${id}&section=${week}`
            : numbered && this.isPage(link.href, '/course/section.php') ? `/course/section.php?id=${id}` : null;
          if (next && !opened.has(next)) {
            opened.add(next);
            waiting.push(next);
          }
        }
      }
    }
    for (const [id, folder] of folders) {
      if (++pages > MAX_PAGES) break;
      const links = readLinks(await this.page(`/mod/folder/view.php?id=${id}`), this.site.root);
      for (const [i, link] of links.filter((l) => this.isPage(l.href, '/pluginfile.php/')).entries()) {
        const last = link.href.pathname.split('/').at(-1) ?? '';
        let name = link.text;
        try {
          name ||= decodeURIComponent(last);
        } catch {
          name ||= last;
        }
        add(`f${id}-${i}`, link.href.href, name, folder.section ? `${folder.section}, ${folder.text}` : folder.text);
      }
    }
    return [...found.values()];
  }

  /** The file itself. Its body has not been read yet, so that a large one can go straight to disk. */
  async file(id: string): Promise<{ name: string; body: ReadableStream<Uint8Array> }> {
    const address = this.known.get(id);
    if (!address) throw new MoodleError('failed');
    let response = await this.ask(address);
    if (/^text\/html/i.test(response.headers.get('content-type') ?? '') && !this.isPage(new URL(response.url || address), '/pluginfile.php/')) {
      // Some files are shown inside a page, with a link to the file on it.
      const html = (await response.text()).slice(0, MAX_PAGE);
      const inside = [...html.matchAll(/\s(?:href|src|data)\s*=\s*["']([^"']*\/pluginfile\.php\/[^"']*\/mod_resource\/content\/[^"']*)["']/gi)][0]?.[1];
      const next = inside && URL.parse(decode(inside), address)?.href;
      if (!next) throw new MoodleError('not-a-file');
      response = await this.ask(next);
    }
    if (!response.body) throw new MoodleError('failed');
    if (Number(response.headers.get('content-length') ?? 0) > MAX_FILE) {
      await response.body.cancel();
      throw new MoodleError('too-large');
    }
    return { name: nameOf(response), body: response.body };
  }
}
