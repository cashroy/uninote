import { describe, expect, it } from 'vitest';
import { MoodleReader, readAddress, readLinks, readSite, safeName } from '../src/moodle-read';

const ROOT = 'https://learn.example.ac.nz/moodle';
const COURSE = `<h3 class="sectionname"><a href="${ROOT}/course/view.php?id=7&section=1">Week 1</a></h3>
  <a class="aalink" href="${ROOT}/mod/resource/view.php?id=11"><span class="instancename">Lecture 1 &amp; intro <span class="accesshide"> File</span></span></a>
  <a href="${ROOT}/mod/folder/view.php?id=12"><span class="instancename">Labs<span class="accesshide"> Folder</span></span></a>
  <h3 class="sectionname">Week 2</h3><a href='${ROOT}/mod/resource/view.php?id=13'>Slides</a>
  <a href="${ROOT}/mod/quiz/view.php?id=14">Quiz</a><a href="https://evil.example/mod/resource/view.php?id=15">Bad</a>
  <script>document.write('<a href="${ROOT}/mod/resource/view.php?id=99">no</a>')</script>`;
const pages: Record<string, () => Response> = {
  '/course/view.php?id=7': () => new Response(COURSE),
  '/course/view.php?id=7&section=1': () => new Response('<a href="/moodle/mod/resource/view.php?id=11">Lecture 1</a>'),
  '/mod/folder/view.php?id=12': () => new Response(`<a href="${ROOT}/pluginfile.php/5/mod_folder/content/0/lab%201.pdf?forcedownload=1">lab 1.pdf</a><a href="https://evil.example/pluginfile.php/x">no</a>`),
  '/mod/resource/view.php?id=11&redirect=1': () => new Response('PDF', { headers: { 'content-type': 'application/pdf', 'content-disposition': 'inline; filename="x.pdf"; filename*=UTF-8\'\'L%C3%A9cture%201.pdf' } }),
  '/mod/resource/view.php?id=13&redirect=1': () => new Response(`<object data="${ROOT}/pluginfile.php/6/mod_resource/content/1/s.pptx"></object>`, { headers: { 'content-type': 'text/html' } }),
  '/pluginfile.php/6/mod_resource/content/1/s.pptx': () => new Response('PPT', { headers: { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="..\\..\\evil.pptx"' } }),
};
const reader = (over: Record<string, () => Response> = {}) => {
  const asked: string[] = [];
  let together = 0;
  const send = async (address: string) => {
    asked.push(address);
    if (++together > 1) throw new Error('Two at once');
    await new Promise((done) => setTimeout(done, 1));
    together--;
    const place = address.slice(ROOT.length);
    const made = { ...pages, ...over }[place] ?? (place.startsWith('/lib/ajax') ? () => Response.json([{ error: false, data: { courses: [{ id: 7, fullname: 'COMPX101 &amp; <b>more</b>' }, { id: 1, fullname: 'Front page' }, { id: 'x', fullname: 'Bad' }] } }]) : null);
    const response = made ? made() : new Response('', { status: 404 });
    if (!response.url) Object.defineProperty(response, 'url', { value: address });
    return response;
  };
  return { asked, moodle: new MoodleReader({ root: ROOT, key: 'k3y' }, send, 0) };
};

describe('the address of a Moodle', () => {
  it.each([['learn.example.ac.nz', 'https://learn.example.ac.nz/'], [' https://learn.example.ac.nz/moodle/my/?token=secret#x ', 'https://learn.example.ac.nz/moodle/my/']])('takes %s', (typed, url) => expect(readAddress(typed)!.href).toBe(url));
  it.each(['', 'http://learn.example.ac.nz', 'file:///c:/', 'https://localhost', 'https://10.0.0.1', 'https://[::1]', 'https://a:b@learn.example.ac.nz', 'javascript:alert(1)', null, 4])('refuses %s', (typed) => expect(readAddress(typed)).toBeNull());
});

describe('knowing that someone is signed in', () => {
  const config = 'M.cfg = {"wwwroot":"https:\\/\\/learn.example.ac.nz\\/moodle","sesskey":"aB3","x":1};';
  it('reads the site from its own page', () => {
    expect(readSite({ config, classes: 'path-my pagelayout-mydashboard' }, `${ROOT}/my/`)).toEqual({ root: ROOT, key: 'aB3' });
  });
  it('is not fooled by the sign-in page, another site, or nonsense', () => {
    expect(readSite({ config, classes: 'path-login notloggedin' }, `${ROOT}/login/`)).toBeNull();
    expect(readSite({ config, classes: '' }, 'https://evil.example/')).toBeNull();
    for (const odd of [null, {}, { config: 4, classes: [] }, { config: 'M.cfg = {}', classes: '' }]) expect(readSite(odd, ROOT)).toBeNull();
  });
});

describe('reading courses and files', () => {
  it('lists courses as plain words', async () => {
    expect(await reader().moodle.courses()).toEqual([{ id: '7', name: 'COMPX101 & more' }]);
  });
  it('uses the front page where the newer way is missing', async () => {
    const over = Object.fromEntries([['/lib/ajax/service.php?sesskey=k3y&info=core_course_get_enrolled_courses_by_timeline_classification', () => new Response('[{"error":true}]')], ['/my/', () => new Response(`<a href="${ROOT}/course/view.php?id=9">STATS111</a>`)]]);
    expect(await reader(over).moodle.courses()).toEqual([{ id: '9', name: 'STATS111' }]);
  });
  it('finds files and folders under their headings, on this site only', async () => {
    const { moodle, asked } = reader();
    await moodle.courses();
    expect(await moodle.files('7')).toEqual([
      { id: 'r11', name: 'Lecture 1 & intro', section: 'Week 1' }, { id: 'r13', name: 'Slides', section: 'Week 2' }, { id: 'f12-0', name: 'lab 1.pdf', section: 'Week 1, Labs' },
    ]);
    expect(asked.every((a) => a.startsWith(ROOT))).toBe(true);
    await expect(moodle.files('8')).rejects.toMatchObject({ problem: 'failed' });
  });
  it('fetches a file that was listed, straight or from inside a page, with a safe name', async () => {
    const { moodle } = reader();
    await moodle.courses();
    await moodle.files('7');
    const one = await moodle.file('r11');
    expect([one.name, await new Response(one.body).text()]).toEqual(['Lécture 1.pdf', 'PDF']);
    expect((await moodle.file('r13')).name).toBe('evil.pptx');
    await expect(moodle.file('r99')).rejects.toMatchObject({ problem: 'failed' });
  });
  it('stops when asked to slow down, or when signed out', async () => {
    const files = (response: () => Response) => {
      const { moodle } = reader({ '/course/view.php?id=7': response });
      return moodle.courses().then(() => moodle.files('7'));
    };
    await expect(files(() => new Response('', { status: 429 }))).rejects.toMatchObject({ problem: 'busy' });
    await expect(files(() => new Response('', { status: 403 }))).rejects.toMatchObject({ problem: 'signed-out' });
    await expect(files(() => Object.defineProperty(new Response('x'), 'url', { value: `${ROOT}/login/index.php` }))).rejects.toMatchObject({ problem: 'signed-out' });
    await expect(files(() => Object.defineProperty(new Response('x'), 'url', { value: 'https://evil.example/' }))).rejects.toMatchObject({ problem: 'signed-out' });
  });
});

describe('small rules', () => {
  it.each([['../../a.pdf', 'a.pdf'], ['CON.txt', '_CON.txt'], ['a\u202Efdp.exe', 'a fdp.exe'], ['...', 'File'], ['a:b?.pdf', 'a b .pdf']])('makes %j safe', (name, safe) => expect(safeName(name)).toBe(safe));
  it('reads links whatever way they are written', () => {
    expect(readLinks('<A HREF=\'/x?a=1&amp;b=2\'>A &#8211; B</A><!-- <a href="/y">no</a> -->', ROOT).map((l) => [l.href.href, l.text])).toEqual([['https://learn.example.ac.nz/x?a=1&b=2', 'A – B']]);
  });
});
