// Connects to a pretend Moodle: signs in inside the separate window, picks files, and checks what the app can never see.
import assert from 'node:assert/strict';
import path from 'node:path';
import { begin, count, open, serve, shot, test } from './app.mjs';

const PASSWORD = 'pretend-password-1';
const asked = [];
let slow = false;
const moodle = await serve(async (request, response) => {
  const url = new URL(request.url, moodle.url);
  const at = url.pathname + url.search;
  asked.push(at);
  const signedIn = /MoodleSession=in/.test(request.headers.cookie ?? '');
  const html = (body, head = '') => response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(`<!doctype html><title>Pretend</title><head>${head}</head>${body}`);
  const to = (where, more = {}) => response.writeHead(303, { location: where, ...more }).end();
  const file = (name, words) => response.writeHead(200, { 'content-type': 'text/plain', 'content-disposition': `attachment; filename="${name}"` }).end(words);
  if (url.pathname === '/login/index.php') {
    if (request.method === 'GET') return html('<body class="notloggedin"><h1>Sign in</h1><form method="post"><input name="username" aria-label="Name"><input name="password" type="password" aria-label="Password"><button>Log in</button></form>');
    let body = '';
    for await (const part of request) body += part;
    return new URLSearchParams(body).get('password') === PASSWORD ? to('/my/', { 'set-cookie': 'MoodleSession=in; Path=/; HttpOnly' }) : to('/login/index.php');
  }
  if (!signedIn) return to('/login/index.php');
  const cfg = `<script>M = {}; M.cfg = ${JSON.stringify({ wwwroot: moodle.url, sesskey: 'k3y' })};</script>`;
  if (url.pathname === '/' || url.pathname === '/my/') return html('<body class="pagelayout-mydashboard"><h1>My courses</h1>', cfg);
  if (url.pathname === '/lib/ajax/service.php') return response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify([{ error: false, data: { courses: [{ id: 7, fullname: 'COMPX101-26A Programming' }, { id: 8, fullname: 'STATS111 Statistics' }] } }]));
  if (url.pathname === '/course/view.php') {
    if (slow) return response.writeHead(429).end();
    return html(`<h3 class="sectionname">Week 1</h3><a href="${moodle.url}/mod/resource/view.php?id=11">Lecture 1</a><a href="${moodle.url}/mod/resource/view.php?id=12">Never picked</a>
      <h3 class="sectionname">Week 2</h3><a href="${moodle.url}/mod/resource/view.php?id=13">Lecture 2</a>`, cfg);
  }
  if (at.startsWith('/mod/resource/view.php?id=11')) return file('Lecture 1.txt', 'Welcome to queues.');
  if (at.startsWith('/mod/resource/view.php?id=13')) return file('Lecture 2.txt', 'Stacks are not fair.');
  response.writeHead(404).end();
});

await test('Connect Moodle', async (folder, after) => {
  after(() => moodle.close());
  const { running, page } = await open(path.join(folder, 'data'), { UNINOTE_FAKE_MOODLE_URL: moodle.url });
  after(() => running.close());
  await begin(page);
  await page.goto('app://uninote/app/moodle');
  const address = page.getByLabel('Address of your Moodle');
  await address.fill('http://learn.example.ac.nz');
  await page.getByRole('button', { name: 'Open Moodle' }).click();
  await page.getByText('That is not an address UniNote can open.').waitFor();
  await shot(page, 'moodle-1-address');

  const signIn = async () => {
    await address.fill(moodle.url);
    const opening = running.waitForEvent('window');
    await page.getByRole('button', { name: 'Open Moodle' }).click();
    const other = await opening;
    await other.getByLabel('Name').fill('pretend');
    // Nothing of the app is in there.
    assert.deepEqual(await other.evaluate(() => [typeof window.uninote, typeof window.require, typeof window.process]), ['undefined', 'undefined', 'undefined']);
    await page.getByText(/Sign in to 127\.0\.0\.1/).waitFor();
    await other.getByLabel('Password').fill(PASSWORD);
    await other.getByRole('button', { name: 'Log in' }).click();
    await page.getByLabel('Course', { exact: true }).waitFor();
  };
  await signIn();
  assert.equal(await running.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => w.isVisible()).length), 1);
  await page.getByLabel('Course', { exact: true }).selectOption({ label: 'COMPX101-26A Programming' });
  await page.getByLabel('Lecture 1').check();
  await page.getByRole('button', { name: 'Pick all in Week 2' }).click();
  await shot(page, 'moodle-2-files');
  await page.getByRole('button', { name: 'Bring in 2 files' }).click();
  await page.getByText('One at a time').waitFor();
  await page.getByRole('button', { name: 'Bring in files' }).waitFor({ timeout: 30_000 });
  await page.waitForFunction(() => true);
  for (let i = 0; i < 50 && (await count(page, 'items')) < 2; i++) await page.waitForTimeout(100);
  assert.equal(await count(page, 'items'), 2);
  assert.ok(!asked.some((a) => a.includes('id=12')), 'a file that was not picked was fetched');

  // Told to slow down: it says so and does not ask again.
  slow = true;
  await page.getByLabel('Course', { exact: true }).selectOption({ label: 'STATS111 Statistics' });
  await page.getByText('Your Moodle asked us to slow down').waitFor();
  const calls = asked.length;
  await page.waitForTimeout(1500);
  assert.equal(asked.length, calls);
  slow = false;

  // Leaving the page signs out: the next time asks for the password again.
  await page.getByRole('link', { name: 'Today' }).first().click();
  await page.waitForTimeout(500);
  assert.equal(await running.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1);
  await page.goto('app://uninote/app/moodle');
  await signIn();
  const held = await page.evaluate(async () => JSON.stringify([Object.entries(localStorage), document.documentElement.outerHTML]));
  assert.ok(!held.includes(PASSWORD));
});
