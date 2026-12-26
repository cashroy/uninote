// Looks for updates on a pretend server on this computer. Nothing is ever installed here.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { begin, open, serve, shot, test } from './app.mjs';

const installer = Buffer.alloc(300_000, 5);
let version = '2.0.0-dev.0';
let hash = createHash('sha512').update(installer).digest('base64');
const server = await serve((request, response) => {
  if (request.url.startsWith('/latest')) return response.end(`version: ${version}\nfiles:\n  - url: setup.exe\n    sha512: ${hash}\n    size: ${installer.length}\npath: setup.exe\nsha512: ${hash}\nreleaseDate: '2027-01-01T00:00:00.000Z'\n`);
  if (request.url === '/setup.exe') return response.writeHead(200, { 'content-length': installer.length }).end(installer);
  response.writeHead(404).end();
});

await test('Updates', async (folder, after) => {
  after(() => server.close());
  // electron-updater keeps what it fetches in LOCALAPPDATA. Point that somewhere temporary too.
  const env = { UNINOTE_UPDATE_URL: server.url, LOCALAPPDATA: path.join(folder, 'local') };
  let { running, page } = await open(path.join(folder, 'data'), env);
  after(() => running.close());
  await begin(page);
  const state = () => page.evaluate(() => window.uninote.updates.now());
  const until = async (wanted) => {
    for (let i = 0; i < 100 && (await state()).state !== wanted; i++) await page.waitForTimeout(100);
    assert.equal((await state()).state, wanted);
  };
  await until('current');

  // An older one is never taken, so nobody is ever moved back.
  version = '1.19.0';
  assert.equal((await page.evaluate(() => window.uninote.updates.check())).state, 'current');

  // One that was changed on the way is refused.
  version = '2.0.1';
  const right = hash;
  hash = createHash('sha512').update('something else').digest('base64');
  await page.evaluate(() => window.uninote.updates.check());
  await until('failed');

  hash = right;
  await page.evaluate(() => window.uninote.updates.check());
  await until('ready');
  await page.getByText('A new version of UniNote is ready.').first().waitFor();
  await shot(page, 'update-ready');
  // While something is being recorded, it will not restart.
  await page.evaluate(() => window.uninote.updates.restart());
  await page.getByRole('button', { name: 'Later' }).click();
  await page.getByText('It goes in when you close the app.').waitFor({ state: 'hidden' });
  await running.close();

  // Where the app cannot replace itself, it only says so and opens the website.
  ({ running, page } = await open(path.join(folder, 'data'), { ...env, UNINOTE_UPDATE_BY_HAND: '1' }));
  await page.getByText('UniNote 2.0.1 is out.').waitFor();
  await shot(page, 'update-by-hand');
  await page.getByRole('button', { name: 'Get it from the website' }).click();
  assert.deepEqual(await running.evaluate(() => globalThis.outside), ['https://uninote.cashroy.uk/#download']);
});
