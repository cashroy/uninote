// Two people on one computer. A key belongs to the library it was added in: the other person's library does not see
// it, cannot use it and cannot remove it, and it goes when that library is removed from the computer.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { begin, browser, open, pretend, serve, test, withDrive } from './app.mjs';

const ANNA = { email: 'anna@example.com', key: 'made-up-key-of-anna-0000' };
const BEN = { email: 'ben@example.com', key: 'made-up-key-of-ben-00000' };
const used = [];
const owners = await serve((request, response) => {
  used.push(request.headers['x-goog-api-key'] ?? request.headers['x-api-key'] ?? request.headers.authorization?.replace('Bearer ', ''));
  request.resume();
  response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ models: [], data: [], has_more: false, first_id: null, last_id: null }));
});

await test('Keys stay with their library', async (folder, after) => {
  const { url, close } = await pretend(5189);
  after(close);
  after(() => owners.close());
  const data = path.join(folder, 'data');
  const google = `${url}/fake-google`;
  const { running, page } = await open(data, { UNINOTE_FAKE_GOOGLE_URL: google, UNINOTE_SITE_URL: url, UNINOTE_FAKE_GEMINI_URL: `${owners.url}/gemini`, UNINOTE_FAKE_CLAUDE_URL: owners.url });
  after(() => running.close());
  await withDrive(page, google);
  await begin(page);

  const signIn = async (email) => {
    await page.goto('app://uninote/app/settings#account');
    await page.getByRole('button', { name: /^Sign in/ }).click();
    await browser(running, { email, go: 'yes' });
  };
  const signOut = async (what) => {
    await page.goto('app://uninote/app/settings#account');
    await page.getByRole('button', { name: 'Sign out' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('radio', { name: what }).check({ force: true });
    await dialog.getByRole('button', { name: 'Sign out' }).click();
  };
  const button = (name) => page.getByRole('button', { name, exact: true });
  const addKey = async (owner, key) => {
    await page.goto('app://uninote/app/settings#ai');
    await button(`Add a ${owner} key`).click();
    await page.getByRole('dialog').getByLabel('Key').fill(key);
    await page.getByRole('dialog').getByRole('button', { name: 'Save key' }).click();
    await button(`Remove ${owner} key`).waitFor();
  };
  const library = () => page.evaluate(() => new Promise((ok) => {
    indexedDB.open('uninote-libraries').onsuccess = ({ target: { result: db } }) => {
      db.transaction('meta').objectStore('meta').get('current').onsuccess = (e) => (db.close(), ok(e.target.result ?? 'uninote'));
    };
  }));
  /** Asks both companies directly, as this library, whatever the settings page shows. */
  const send = async () => {
    used.length = 0;
    const name = await library();
    const answers = await page.evaluate(async (mine) => {
      const { ai } = window.uninote;
      const claude = { model: 'claude-opus-5-6', system: 's', user: 'u', maxOutput: 100 };
      return [
        (await ai.send(mine, 'one', 'gemini-generate', JSON.stringify({ model: 'gemini-test', input: 'x' }))).status,
        (await ai.send(mine, 'two', 'claude-generate', JSON.stringify(claude))).status,
      ];
    }, name);
    return { answers, used: [...used] };
  };
  const files = () => readdirSync(data).filter((f) => f.includes('-key'));

  await signIn(ANNA.email);
  await page.getByText('Up to date').waitFor();
  const annas = await library();
  await addKey('Gemini', ANNA.key);
  await addKey('Claude', ANNA.key);
  await signOut('Keep them');
  await page.getByText('You are signed out.').waitFor();

  await signIn(BEN.email);
  await button(`Open notes for ${BEN.email}`).click();
  await page.getByText('Up to date').waitFor();
  assert.notEqual(await library(), annas);
  await page.goto('app://uninote/app/settings#ai');
  await button('Add a Gemini key').waitFor({ timeout: 8000 });
  await button('Add a Claude key').waitFor({ timeout: 8000 });
  assert.deepEqual(await send(), { answers: [401, 401], used: [] });

  // Ben's own key is his, and removing it leaves Anna's.
  await addKey('Gemini', BEN.key);
  assert.equal((await send()).used[0], BEN.key);
  await button('Remove Gemini key').click();
  await button('Add a Gemini key').waitFor();
  assert.deepEqual((await send()).used, []);

  // A name that is not a library's never becomes part of a file name.
  for (const name of ['../uninote', 'uninote/../x', 'uninote-ABCDEFGH', 'uninote-abcdefgh\n', 'files', '', undefined, ['uninote']]) {
    assert.equal(await page.evaluate((n) => window.uninote.ai.hasKey(n, 'gemini').then(() => 'answered', () => 'refused'), name), 'refused', String(name));
  }

  await page.goto('app://uninote/app/settings#account');
  await button(`Open ${ANNA.email}`).click();
  await page.getByRole('link', { name: 'COMPX101' }).first().waitFor();
  assert.equal(await library(), annas);
  await page.goto('app://uninote/app/settings#ai');
  await button('Remove Gemini key').waitFor();
  await button('Remove Claude key').waitFor();
  assert.ok((await send()).used.every((key) => key === ANNA.key) && used.length >= 2);
  assert.equal(files().length, 2);

  // Removing the notes from this computer takes the keys along.
  await signIn(ANNA.email);
  await page.getByText('Up to date').waitFor();
  await signOut('Remove them');
  await page.waitForURL('app://uninote/app/**');
  for (let i = 0; i < 50 && files().length; i++) await page.waitForTimeout(100);
  assert.deepEqual(files(), []);
  assert.equal(await page.evaluate((name) => window.uninote.ai.hasKey(name, 'gemini'), annas), null);
});
