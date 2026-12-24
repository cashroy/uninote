// Proves that signing in and syncing work in the real desktop app, against the pretend Google: through the
// address on this computer, across a restart, and that nothing readable is left on disk.
import { _electron as electron } from '@playwright/test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = 5186;
const google = `http://localhost:${PORT}/fake-google`;
const email = 'desktop@example.com';

const server = spawn(process.execPath, [fileURLToPath(new URL('../../../packages/sync/dev/serve.mjs', import.meta.url)), '--built', `--port=${PORT}`], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok, no) => {
  server.stdout.once('data', ok);
  server.once('exit', () => no(new Error('The pretend Google did not start')));
});
const control = async (body) => (await fetch(`${google}/control`, { method: 'POST', body: JSON.stringify({ email, ...body }) })).json();

async function open(userData) {
  const { ELECTRON_RUN_AS_NODE: _, UNINOTE_DEV_URL: __, ...env } = process.env;
  const running = await electron.launch({ args: [app], timeout: 20_000, env: { ...env, UNINOTE_USER_DATA: userData, UNINOTE_FAKE_GOOGLE_URL: google } });
  // Instead of opening a browser, write down the address it would have opened.
  await running.evaluate(({ shell }) => {
    shell.openExternal = async (address) => void (globalThis.opened = address);
  });
  const page = await running.firstWindow();
  page.setDefaultTimeout(15_000);
  // The app asks the real Drive address, which its security policy allows, and gets the pretend one.
  await page.route('https://www.googleapis.com/**', async (route) => {
    const request = route.request();
    const { host: _host, ...headers } = await request.allHeaders();
    const response = await fetch(request.url().replace('https://www.googleapis.com', google), { method: request.method(), headers, body: request.postDataBuffer() ?? undefined });
    const { 'content-encoding': _, 'content-length': __, ...answer } = Object.fromEntries(response.headers);
    await route.fulfill({ status: response.status, headers: { ...answer, 'access-control-allow-origin': 'app://uninote' }, body: Buffer.from(await response.arrayBuffer()) });
  });
  page.on('console', (m) => m.type() === 'error' && console.error('console:', m.text()));
  await page.waitForSelector('h1');
  return { running, page };
}

async function browser(running, answer) {
  let address;
  for (let i = 0; i < 100 && !address; i++) {
    address = await running.evaluate(() => {
      const { opened } = globalThis;
      globalThis.opened = undefined;
      return opened;
    });
    if (!address) await new Promise((r) => setTimeout(r, 100));
  }
  assert.match(new URL(address).searchParams.get('redirect_uri'), /^http:\/\/127\.0\.0\.1:\d+$/);
  // A stranger calling the address on this computer must not get anywhere.
  assert.equal((await fetch(`${new URL(address).searchParams.get('redirect_uri')}/?code=stolen&state=guess`)).status, 404);
  return (await fetch(address, { method: 'POST', body: new URLSearchParams({ email, drive: 'on', ...answer }) })).text();
}

const folder = mkdtempSync(path.join(tmpdir(), 'uninote-e2e-'));
let current;
try {
  current = await open(folder);
  let { running, page } = current;
  await page.getByRole('textbox', { name: /1$/ }).fill('COMPX101');
  await page.getByRole('button', { name: /^Start with/ }).click();
  await page.getByRole('heading', { name: 'COMPX101' }).waitFor();
  await page.goto('app://uninote/app/settings#account');
  await page.getByRole('button', { name: 'Sign in with Google' }).click();
  await browser(running, { go: 'no' });
  await page.getByText('Sign-in was cancelled. Nothing changed.').waitFor();
  await page.getByRole('button', { name: 'Sign in with Google' }).click();
  assert.match(await browser(running, { go: 'yes' }), /Back to UniNote/);
  await page.getByText('Up to date').waitFor();
  assert.equal(await page.getByRole('radio', { name: 'Keep all' }).isChecked(), true);
  assert.ok((await control({})).hidden.some((n) => /^(log|snapshot)-/.test(n)));
  console.log('Desktop sign-in and first sync: works');

  const kept = path.join(folder, 'google-sign-in.bin');
  assert.ok(existsSync(kept));
  assert.doesNotMatch(readFileSync(kept, 'latin1'), /desktop@example|refresh/i);
  await running.close();
  current = await open(folder);
  ({ running, page } = current);
  await page.goto('app://uninote/app/settings#account');
  await page.getByText('Up to date').waitFor();
  console.log('Still signed in after a restart, and kept encrypted: works');

  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click();
  await page.getByText('You are signed out.').waitFor();
  assert.equal(existsSync(kept), false);
  await page.goto('app://uninote/app/');
  await page.getByRole('link', { name: 'COMPX101' }).first().waitFor();
  console.log('Desktop sync: pass');
} finally {
  await current?.running.close().catch(() => undefined);
  server.kill();
  rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
}
