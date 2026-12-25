// What the desktop tests share. Every test uses temporary folders and invented files, never the student's own.
import { _electron as electron } from '@playwright/test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Resolved, because a trailing backslash breaks argument quoting on Windows.
export const APP = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
/** UNINOTE_SHOTS=<folder> keeps pictures of each step, in light and dark. */
const shots = process.env.UNINOTE_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

export async function open(userData, env = {}, args = []) {
  const { ELECTRON_RUN_AS_NODE: _, UNINOTE_DEV_URL: __, UNINOTE_V1_FOLDER: ___, ...rest } = process.env;
  const running = await electron.launch({ args: [APP, ...args], timeout: 30_000, env: { ...rest, UNINOTE_USER_DATA: userData, ...env } });
  // Nothing in a test may open the real browser. It writes down the address instead.
  await running.evaluate(({ shell }) => {
    globalThis.outside = [];
    shell.openExternal = async (address) => void globalThis.outside.push(address);
  });
  const page = await running.firstWindow();
  page.setDefaultTimeout(15_000);
  page.on('pageerror', (e) => console.error('page error:', e.message));
  page.on('console', (m) => m.type() === 'error' && console.error('console:', m.text()));
  await page.waitForSelector('h1');
  return { running, page };
}

export async function shot(page, name) {
  if (!shots) return;
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(shots, `${name}-${colorScheme}.png`) });
  }
  await page.emulateMedia({ colorScheme: null });
}

/** Past the first start, with one paper. */
export async function begin(page) {
  await page.getByRole('textbox', { name: /1$/ }).fill('COMPX101');
  await page.getByRole('button', { name: /^Start with/ }).click();
  await page.getByRole('heading', { name: 'COMPX101' }).waitFor();
}

export const count = (page, table) => page.evaluate(async (store) => {
  const db = await new Promise((ok, no) => {
    const r = indexedDB.open('uninote');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  const all = await new Promise((ok) => (db.transaction(store).objectStore(store).getAll().onsuccess = (e) => ok(e.target.result)));
  db.close();
  return all.filter((r) => !r.deletedAt).length;
}, table);

export async function serve(handle) {
  const server = createServer((request, response) => void Promise.resolve(handle(request, response)).catch((error) => {
    console.error(error);
    response.writeHead(500).end();
  }));
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => (server.closeAllConnections(), server.close()) };
}

/** Runs a test with a temporary folder, and always tidies up. */
export async function test(name, run) {
  const folder = mkdtempSync(path.join(tmpdir(), 'uninote-e2e-'));
  const undo = [];
  try {
    await run(folder, (f) => undo.push(f));
    console.log(`${name}: pass`);
  } finally {
    for (const f of undo.reverse()) await Promise.resolve(f()).catch(() => undefined);
    try {
      rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch {
      // Windows can hold on to the folder of a program that just ended. It is in the temporary files either way.
      console.log(`Left behind: ${folder}`);
    }
  }
}

/** Ends the app and everything it started, without letting it finish anything. */
export async function crash(running) {
  const { pid } = running.process();
  const gone = new Promise((ok) => running.process().once('exit', ok));
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
  else process.kill(pid, 'SIGKILL');
  await gone;
  await new Promise((ok) => setTimeout(ok, 500));
}

/** The site, with a pretend Google and a pretend AI behind the real server code. */
export async function pretend(port) {
  const server = spawn(process.execPath, [fileURLToPath(new URL('../../../packages/sync/dev/serve.mjs', import.meta.url)), '--built', `--port=${port}`], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, no) => {
    server.stdout.once('data', ok);
    server.once('exit', () => no(new Error('The pretend Google did not start')));
  });
  return { url: `http://localhost:${port}`, close: () => server.kill() };
}

/** The app asks the real Drive address, which its security policy allows, and gets the pretend one. */
export const withDrive = (page, google) => page.route('https://www.googleapis.com/**', async (route) => {
  const request = route.request();
  const { host: _host, ...headers } = await request.allHeaders();
  const response = await fetch(request.url().replace('https://www.googleapis.com', google), { method: request.method(), headers, body: request.postDataBuffer() ?? undefined });
  const { 'content-encoding': _, 'content-length': __, ...answer } = Object.fromEntries(response.headers);
  await route.fulfill({ status: response.status, headers: { ...answer, 'access-control-allow-origin': 'app://uninote' }, body: Buffer.from(await response.arrayBuffer()) });
});

/** What the student does in their browser: answers the pretend Google. */
export async function browser(running, answer) {
  let address;
  for (let i = 0; i < 100 && !address; i++) {
    address = await running.evaluate(() => {
      return globalThis.outside.shift();
    });
    if (!address) await new Promise((r) => setTimeout(r, 100));
  }
  assert.match(new URL(address).searchParams.get('redirect_uri'), /^http:\/\/127\.0\.0\.1:\d+$/);
  // A stranger calling the address on this computer must not get anywhere.
  assert.equal((await fetch(`${new URL(address).searchParams.get('redirect_uri')}/?code=stolen&state=guess`)).status, 404);
  return (await fetch(address, { method: 'POST', body: new URLSearchParams({ drive: 'on', ...answer }) })).text();
}
