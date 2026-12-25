// Proves that signing in and syncing work in the real desktop app, against the pretend Google: through the
// address on this computer, across a restart, and that nothing readable is left on disk.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { begin, browser, open as start, pretend, test, withDrive } from './app.mjs';

const email = 'desktop@example.com';
const { url, close } = await pretend(5186);
const google = `${url}/fake-google`;
const control = async (body) => (await fetch(`${google}/control`, { method: 'POST', body: JSON.stringify({ email, ...body }) })).json();
const open = async (folder) => {
  const opened = await start(folder, { UNINOTE_FAKE_GOOGLE_URL: google });
  await withDrive(opened.page, google);
  return opened;
};

await test('Desktop sync', async (folder, after) => {
  after(close);
  let current;
  after(() => current?.running.close());
  current = await open(folder);
  let { running, page } = current;
  await begin(page);
  await page.goto('app://uninote/app/settings#account');
  await page.getByRole('button', { name: 'Sign in with Google' }).click();
  await browser(running, { email, go: 'no' });
  await page.getByText('Sign-in was cancelled. Nothing changed.').waitFor();
  await page.getByRole('button', { name: 'Sign in with Google' }).click();
  assert.match(await browser(running, { email, go: 'yes' }), /Back to UniNote/);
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
});
