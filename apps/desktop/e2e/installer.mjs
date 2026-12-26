// What the installer tests share. They only ever touch the copy called "UniNote Trial".
import { chromium } from '@playwright/test';
import { spawn, spawnSync } from 'node:child_process';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';

export const REG = 'HKCU\\Software\\Classes';
export const reg = (...args) => spawnSync('reg', args, { encoding: 'utf8' });
export const wait = (ms) => new Promise((done) => setTimeout(done, ms));
export const until = async (what, check, seconds = 90) => {
  for (let i = 0; i < seconds * 4; i++) {
    if (await check()) return;
    await wait(250);
  }
  throw new Error(`Waited too long for ${what}`);
};
/** An installer or uninstaller, without its window. NSIS wants the folder last and without quotes. */
export const run = (file, folder) => spawnSync(file, ['/S', folder], { windowsVerbatimArguments: true }).status;
export const installed = (version) =>
  reg('query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall', '/s', '/f', 'UniNote Trial', '/d').stdout.includes(`UniNote Trial ${version}`);

/** A pretend update server: the files of one folder, on this computer only. */
export function updatesFrom(folder, asked) {
  return createServer((request, response) => {
    const file = path.join(folder, path.basename(decodeURIComponent(new URL(request.url, 'http://x').pathname)));
    asked.push(`${request.url} ${request.headers.range ?? ''}`);
    if (!existsSync(file)) return response.writeHead(404).end();
    const { size } = statSync(file);
    const [, from, to] = /^bytes=(\d+)-(\d+)$/.exec(request.headers.range ?? '') ?? [];
    if (from === undefined) return createReadStream(file).pipe(response.writeHead(200, { 'content-length': size }));
    createReadStream(file, { start: Number(from), end: Number(to) }).pipe(response.writeHead(206, { 'content-length': to - from + 1, 'content-range': `bytes ${from}-${to}/${size}` }));
  }).listen(5390, '127.0.0.1');
}

let port = 9340;
const running = new Set();
/** For a test that failed: an app that is still open cannot be removed. */
export const stopCopies = () => {
  for (const child of running) {
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else child.kill('SIGKILL');
  }
  return wait(running.size ? 1500 : 0);
};
/** Starts an installed copy and looks inside through its debugging port, because it refuses Playwright's usual way in. */
export async function startCopy(exe, env, args = []) {
  const at = ++port;
  const child = spawn(exe, [`--remote-debugging-port=${at}`, ...args], { env, stdio: 'ignore' });
  running.add(child);
  const gone = new Promise((done) => child.once('exit', done)).then(() => running.delete(child));
  let browser;
  await until('the app to start', async () => (browser = await chromium.connectOverCDP(`http://127.0.0.1:${at}`).catch(() => null)), 40);
  await until('its window', () => browser.contexts()[0]?.pages().length > 0);
  const page = browser.contexts()[0].pages()[0];
  page.setDefaultTimeout(30_000);
  return {
    page,
    /** The way a student closes it. */
    close: async () => {
      // On a Mac the app stays when its window closes, so it is asked to quit.
      if (process.platform === 'darwin') child.kill('SIGTERM');
      else await page.evaluate(() => window.close());
      await Promise.race([gone, wait(20_000).then(() => {
        throw new Error('It did not close');
      })]);
    },
  };
}
