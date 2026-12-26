import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkLink, isPublicAddress } from '../src/ics/guard';
import { Allowance } from '../src/ics/limit';
import app from '../src/index';

const SECRET = 'not-a-real-token';
const PATH = `/calendar/export_execute.php?userid=1&authtoken=${SECRET}&preset_what=all&preset_time=recentupcoming`;
const LINK = `https://moodle.university.ac.nz${PATH}`;
const BODY = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n';
const calendar = (body: BodyInit = BODY, headers: Record<string, string> = {}) => new Response(body, { headers: { 'content-type': 'text/calendar; charset=utf-8', ...headers } });
const redirect = (to: string) => new Response(null, { status: 302, headers: { location: to } });

let dns: Record<string, string[]>;
let site: (url: URL, init: RequestInit) => Response | Promise<Response>;
let visited: string[];
let sent: RequestInit[];
const logs: unknown[] = [];

beforeEach(() => {
  dns = {};
  site = () => calendar();
  visited = [];
  sent = [];
  logs.length = 0;
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, level).mockImplementation((...args) => void logs.push(...args));
  vi.stubGlobal('fetch', async (input: string | URL, init: RequestInit = {}) => {
    // As the real runtime does. Node allows it, which hid a mistake once.
    if (init.redirect === 'error') throw new TypeError('Invalid redirect value');
    const url = new URL(input);
    if (url.hostname === 'cloudflare-dns.com') {
      expect(url.href).not.toContain(SECRET);
      const wanted = url.searchParams.get('type') === 'A' ? 1 : 28;
      const all = dns[url.searchParams.get('name')!] ?? ['130.217.1.1'];
      return Response.json({ Answer: [{ type: 5, data: 'cname.example.' }, ...all.map((data) => ({ type: data.includes(':') ? 28 : 1, data })).filter((a) => a.type === wanted)] });
    }
    visited.push(url.href);
    sent.push(init);
    return site(url, init);
  });
});
afterEach(() => {
  // Whatever happened, the secret is in no log.
  expect(JSON.stringify(logs)).not.toContain(SECRET);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

let caller = 0;
const ask = (link: unknown, headers: Record<string, string> = {}, body = JSON.stringify({ link })) =>
  app.request('https://uninote.example.org/api/ics', {
    method: 'POST', body,
    headers: { Origin: 'https://uninote.example.org', 'X-UniNote': '1', 'Content-Type': 'application/json', 'CF-Connecting-IP': `198.51.100.${caller++}`, ...headers },
  }, {} as never);
const problem = async (response: Response | Promise<Response>) => {
  const r = await response;
  const text = await r.text();
  expect(text).not.toContain(SECRET);
  return (JSON.parse(text) as { error: string }).error;
};

describe('fetching a calendar', () => {
  it('passes a Moodle calendar on, and keeps no copy', async () => {
    const response = await ask(LINK);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(BODY);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('content-type')).toBe('text/calendar; charset=utf-8');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(visited).toEqual([LINK]);
    // Nothing about the student goes along.
    expect(Object.keys(sent[0]!.headers!).sort()).toEqual(['Accept', 'User-Agent']);
    expect(sent[0]!.redirect).toBe('manual');
  });
  it('works for a Moodle in a folder, and for webcal links', async () => {
    expect((await ask(`webcal://learn.college.edu/moodle${PATH}`)).status).toBe(200);
    expect(visited[0]).toBe(`https://learn.college.edu/moodle${PATH}`);
  });
  it('only answers our own pages', async () => {
    expect(await problem(ask(LINK, { Origin: 'https://evil.example.org' }))).toBe('wrong_origin');
    expect(await problem(ask(LINK, { 'X-UniNote': '' }))).toBe('wrong_origin');
    expect(await problem(ask(LINK, { 'Sec-Fetch-Site': 'cross-site' }))).toBe('wrong_origin');
    expect((await app.request(`https://uninote.example.org/api/ics?link=${encodeURIComponent(LINK)}`)).status).toBe(404);
    expect(visited).toEqual([]);
  });
  it('refuses broken requests', async () => {
    for (const body of ['', 'null', '[]', '{"link":5}', '{', `{"link":"${'x'.repeat(5000)}"}`]) expect(await problem(ask('', {}, body))).toBe('bad_link');
  });

  it('refuses hostile addresses without connecting', async () => {
    const hosts = [
      'localhost', '127.0.0.1', '127.1', '2130706433', '0x7f000001', '0177.0.0.1', '0.0.0.0', '10.0.0.8', '192.168.1.1', '169.254.169.254', '[::1]',
      '[::ffff:127.0.0.1]', '[fe80::1]', '[fd00::1]', '8.8.8.8', 'intranet', 'moodle.local', 'moodle.internal', 'metadata.google.internal', 'router.lan',
      'a.localhost', 'moodle.test', '１２７.0.0.1', '127。0。0。1', 'uninote.example.org', 'moodle.university.ac.nz.', 'moodle.university.ac.nz:8443', 'moodle.university.ac.nz:22',
    ];
    for (const host of hosts) expect([host, await problem(ask(`https://${host}${PATH}`))]).toEqual([host, 'blocked']);
    for (const link of [
      `http://moodle.university.ac.nz${PATH}`, `ftp://moodle.university.ac.nz${PATH}`, `file:///etc/passwd`, 'javascript:alert(1)', 'data:text/calendar,BEGIN:VCALENDAR',
      `https://me:pw@moodle.university.ac.nz${PATH}`, `https://moodle.university.ac.nz@127.0.0.1${PATH}`, 'moodle.university.ac.nz', '',
    ]) expect([link, await problem(ask(link))]).toEqual([link, 'bad_link']);
    for (const link of [
      'https://moodle.university.ac.nz/', 'https://moodle.university.ac.nz/calendar/export_execute.php', 'https://moodle.university.ac.nz/admin.php?authtoken=x',
      'https://moodle.university.ac.nz/x?next=/calendar/export_execute.php&authtoken=1', 'https://moodle.university.ac.nz/calendar/export_execute.php/../../admin?authtoken=1',
    ]) expect([link, await problem(ask(link))]).toEqual([link, 'not_moodle']);
    expect(visited).toEqual([]);
  });
  it('refuses a public name that leads to a private address', async () => {
    for (const address of ['127.0.0.1', '10.1.2.3', '100.64.0.1', '169.254.169.254', '172.20.0.1', '::1', 'fe80::1', 'fd12::1', '::ffff:10.0.0.1', '64:ff9b::a00:1', '2002:7f00:1::']) {
      dns['moodle.university.ac.nz'] = ['130.217.1.1', address];
      expect([address, await problem(ask(LINK))]).toEqual([address, 'blocked']);
    }
    dns['moodle.university.ac.nz'] = [];
    expect(await problem(ask(LINK))).toBe('unreachable');
    expect(visited).toEqual([]);
  });

  it('follows a redirect only to somewhere just as safe', async () => {
    site = (url) => (url.hostname.startsWith('moodle') ? redirect(`https://learn.university.ac.nz${PATH}`) : calendar());
    expect((await ask(LINK)).status).toBe(200);
    expect(visited).toHaveLength(2);
    for (const [to, why] of [
      [`http://learn.university.ac.nz${PATH}`, 'bad_link'], [`https://127.0.0.1${PATH}`, 'blocked'], [`https://[::1]${PATH}`, 'blocked'], [`//10.0.0.1${PATH}`, 'blocked'],
      ['/login/index.php', 'not_moodle'], ['file:///etc/passwd', 'bad_link'], [`https://rebind.university.ac.nz${PATH}`, 'blocked'], ['http://[', 'bad_link'],
    ] as const) {
      dns['rebind.university.ac.nz'] = ['127.0.0.1'];
      visited = [];
      site = () => redirect(to);
      expect([to, await problem(ask(LINK))]).toEqual([to, why]);
      expect(visited).toEqual([LINK]);
    }
  });
  it('gives up on a redirect that never ends', async () => {
    site = () => redirect(PATH);
    expect(await problem(ask(LINK))).toBe('too_many_redirects');
    expect(visited).toHaveLength(4);
  });

  it('accepts calendars only', async () => {
    site = () => new Response('<html>Log in</html>', { headers: { 'content-type': 'text/html' } });
    expect(await problem(ask(LINK))).toBe('not_calendar');
    site = () => new Response(BODY, { headers: { 'content-type': 'text/html' } });
    expect(await problem(ask(LINK))).toBe('not_calendar');
    site = () => calendar('Invalid authentication');
    expect(await problem(ask(LINK))).toBe('not_calendar');
    site = () => calendar('<script>1</script>BEGIN:VCALENDAR\n');
    expect(await problem(ask(LINK))).toBe('not_calendar');
    site = () => new Response('no', { status: 403 });
    expect(await problem(ask(LINK))).toBe('refused');
    site = () => new Response('no', { status: 404 });
    expect(await problem(ask(LINK))).toBe('not_found');
    site = () => calendar(`\ufeff${BODY}`);
    expect((await ask(LINK)).status).toBe(200);
  });
  it('stops reading what is too large, whatever its headers say', async () => {
    site = () => calendar(BODY, { 'content-length': '9000000' });
    expect(await problem(ask(LINK))).toBe('too_large');
    let given = 0;
    site = () => calendar(new ReadableStream({ pull: (c) => (given += 100_000, c.enqueue(new TextEncoder().encode(BODY.padEnd(100_000)))) }));
    expect(await problem(ask(LINK))).toBe('too_large');
    expect(given).toBeLessThan(2_500_000);
  });
  it('gives up when the site is slow or cannot be reached', async () => {
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => AbortSignal.abort());
    site = (_, init) => Promise.reject((init.signal as AbortSignal).reason as Error);
    expect(await problem(ask(LINK))).toBe('timeout');
    vi.mocked(AbortSignal.timeout).mockImplementation(() => new AbortController().signal);
    site = () => Promise.reject(new TypeError(`fetch failed for ${LINK}`));
    expect(await problem(ask(LINK))).toBe('unreachable');
  });
  it('limits how often one address may ask', async () => {
    const from = { 'CF-Connecting-IP': '203.0.113.9' };
    for (let i = 0; i < 10; i++) expect((await ask(LINK, from)).status).toBe(200);
    expect(await problem(ask(LINK, from))).toBe('too_many');
    expect((await ask(LINK)).status).toBe(200);
  });
});

describe('guards', () => {
  it('knows public addresses from the rest', () => {
    for (const ip of ['130.217.1.1', '8.8.8.8', '172.32.0.1', '2606:4700::1111', '2404:138::1', '2002:808:808::']) expect([ip, isPublicAddress(ip)]).toEqual([ip, true]);
    for (const ip of ['0.0.0.0', '100.100.100.100', '198.18.0.1', '224.0.0.1', '255.255.255.255', '192.0.2.1', '::', 'ff02::1', '2001:db8::1', '2001::1', '3fff::1', '::7f00:1', '', 'x', '1.2.3', '1.2.3.999', '1:2:3', ':::', '2606::1::2']) {
      expect([ip, isPublicAddress(ip)]).toEqual([ip, false]);
    }
  });
  it('takes the part after # away', () => expect((checkLink(`${LINK}#x`) as URL).href).toBe(LINK));
  it('remembers a bounded number of people and starts again each minute', () => {
    let now = 0;
    const a = new Allowance({ each: 2, all: 5, seconds: 60 }, () => now);
    expect(['x', 'x', 'x', 'y', 'z', 'w', 'v'].map((w) => a.take(w))).toEqual([true, true, false, true, true, true, false]);
    now = 60_000;
    expect(a.take('x')).toBe(true);
  });
});
