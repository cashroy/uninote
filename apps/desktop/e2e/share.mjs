// Sharing a copy by link from the desktop app, against the real Worker code with a pretend store and a pretend Google.
import assert from 'node:assert/strict';
import path from 'node:path';
import { begin, browser, open, pretend, shot, test, withDrive } from './app.mjs';

await test('Sharing on the desktop', async (folder, after) => {
  const { url, close } = await pretend(5190);
  after(close);
  const env = { UNINOTE_FAKE_GOOGLE_URL: `${url}/fake-google`, UNINOTE_SITE_URL: url };
  const { running, page } = await open(path.join(folder, 'data'), env);
  after(() => running.close());
  await withDrive(page, env.UNINOTE_FAKE_GOOGLE_URL);
  await begin(page);
  await page.goto('app://uninote/app/settings#account');
  await page.getByRole('button', { name: 'Sign in with Google' }).click();
  await browser(running, { email: 'share@example.com', go: 'yes' });
  await page.getByText('Up to date').waitFor();

  await page.goto('app://uninote/app/papers');
  await page.getByRole('heading', { level: 1, name: 'COMPX101' }).waitFor();
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Share the setup' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Make the link' }).click();
  const link = await dialog.getByRole('textbox', { name: 'Link' }).inputValue();
  // An address other people can open, not one that only works in this app.
  assert.match(link, /^https:\/\/uninote\.cashroy\.uk\/app\/shared#[\w-]{22}$/);
  await dialog.getByRole('button', { name: 'Done' }).click();

  const openLink = async () => {
    await page.goto('app://uninote/app/settings#sharing');
    await page.getByRole('button', { name: 'Open a link you were sent' }).click();
    await dialog.getByRole('textbox', { name: 'Link' }).fill(link);
    await dialog.getByRole('button', { name: 'Open' }).click();
  };
  // Pasting it where things are found works as well.
  await page.goto('app://uninote/app/');
  await page.getByRole('combobox', { name: 'Ask, find or drop a file' }).last().fill(link);
  await page.getByRole('option', { name: 'Open what was shared with you' }).click();
  await page.getByText('Another person made this', { exact: false }).waitFor();
  await openLink();
  await page.getByText('Another person made this', { exact: false }).waitFor();
  await shot(page, 'shared');
  await page.getByRole('button', { name: 'Add to mine' }).click();
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await page.waitForURL(/\/app\/papers\//);
  await page.goto('app://uninote/app/papers/all');
  await page.getByRole('main').getByText('COMPX101').nth(1).waitFor();

  await page.goto('app://uninote/app/settings#sharing');
  await page.getByRole('button', { name: /^End the link to/ }).click();
  await dialog.getByRole('button', { name: 'End the link' }).click();
  await page.getByText('You have not shared anything.').waitFor();
  await openLink();
  await page.getByRole('heading', { name: 'There is nothing here' }).waitFor();

  // Only these three things can be asked for, whatever the page says.
  assert.equal(await page.evaluate(async () => (await window.uninote.share('../auth/token', '{}')).status), 400);
});
