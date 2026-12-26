// Tries the real installer on Windows: installs, saves, restarts, updates, and removes it again. Not part of `run.mjs`,
// because the installers have to be made first. Only ever with trial copies, which keep away from an installed UniNote:
//
//   npm run package -- --trial=http://127.0.0.1:5390 --version=2.0.1 --out=<one>
//   npm run package -- --trial=http://127.0.0.1:5390 --version=2.0.2 --out=<two>
//   node apps/desktop/e2e/installed.mjs <one>/UniNote-Trial-Setup-2.0.1.exe <two>
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { begin, count, shot, test } from './app.mjs';
import { installed, REG, reg, run, startCopy, stopCopies, until, updatesFrom, wait } from './installer.mjs';

const [first, next] = process.argv.slice(2);
assert.match(path.basename(first ?? ''), /^UniNote-Trial-Setup-/, 'Only a trial copy may be installed by a test');
await test('Installed copy', async (folder, after) => {
  const home = path.join(folder, 'app');
  const exe = path.join(home, 'UniNote Trial.exe');
  const asked = [];
  const server = updatesFrom(next, asked);
  after(() => server.close());

  const started = Date.now();
  // NSIS wants /D last and without quotes.
  assert.equal(run(first, `/D=${home}`), 0);
  assert.ok(existsSync(exe));
  console.log(`Installed in ${Math.round((Date.now() - started) / 1000)} s`);
  after(async () => {
    const remove = path.join(home, 'Uninstall UniNote Trial.exe');
    if (existsSync(remove)) run(remove, `_?=${home}`);
  });
  after(stopCopies);
  assert.match(reg('query', `${REG}\\UniNote Trial.File\\shell\\open\\command`, '/ve').stdout, /UniNote Trial\.exe" "%1"/);
  assert.equal(reg('query', `${REG}\\.pdf\\OpenWithProgids`, '/v', 'UniNote Trial.File').status, 0);
  for (const file of ['LICENSE.electron.txt', 'LICENSES.chromium.html', 'resources/web/licences.txt', 'resources/web/models/LICENCES.txt', 'resources/app-update.yml']) assert.ok(existsSync(path.join(home, file)), `${file} is missing`);

  const data = path.join(folder, 'data');
  const { ELECTRON_RUN_AS_NODE: _, ...inherited } = process.env;
  const env = { ...inherited, UNINOTE_USER_DATA: data, LOCALAPPDATA: path.join(folder, 'local') };
  const start = (...args) => startCopy(exe, env, args);

  const file = path.join(folder, 'Opened with it.pdf');
  writeFileSync(file, '%PDF-1.4\n%%EOF');
  let { page, close } = await start(file);
  await page.waitForSelector('h1');
  assert.equal(await page.evaluate(() => window.uninote.version), '2.0.1');
  // A trial copy never looks for the real version 1 library.
  assert.deepEqual(await page.evaluate(() => window.uninote.v1.look()), { ok: false, reason: 'none' });
  await begin(page);
  await page.getByRole('dialog').getByText('COMPX101').click();
  await until('the file', async () => (await count(page, 'items')) === 1);
  await page.goto('app://uninote/app/settings#recordings');
  assert.equal(await page.evaluate(() => fetch('/app/models/LICENCES.txt').then((r) => r.status)), 200);
  assert.equal(await page.getByText('does not come with the part that makes transcripts').count(), 0);
  await page.getByRole('button', { name: 'All licences' }).click();
  await page.getByText('ts-fsrs').first().waitFor();
  await shot(page, 'installed-licences');
  await close();

  ({ page, close } = await start());
  await page.getByRole('link', { name: 'COMPX101' }).first().waitFor();
  assert.equal(await count(page, 'items'), 1);
  console.log('Kept after a restart');

  // The update comes down while the app is open, and goes in when it closes.
  await page.evaluate(() => void window.uninote.updates.check());
  await until('the update', async () => (await page.evaluate(() => window.uninote.updates.now())).state === 'ready', 120);
  await page.getByText('A new version of UniNote is ready.').first().waitFor();
  assert.equal(await page.evaluate(() => window.uninote.version), '2.0.1');
  await close();
  await until('the installer', () => installed('2.0.2'), 120);
  await wait(3000);
  ({ page, close } = await start());
  assert.equal(await page.evaluate(() => window.uninote.version), '2.0.2');
  await page.getByRole('link', { name: 'COMPX101' }).first().waitFor();
  assert.equal(await count(page, 'items'), 1);
  console.log(`Updated, and kept after it (${asked.filter((a) => a.includes('.exe ')).length} requests for the installer)`);
  await close();

  const remove = path.join(home, 'Uninstall UniNote Trial.exe');
  assert.equal(run(remove, `_?=${home}`), 0);
  assert.equal(existsSync(exe), false);
  assert.notEqual(reg('query', `${REG}\\UniNote Trial.File`).status, 0);
  assert.notEqual(reg('query', `${REG}\\.pdf\\OpenWithProgids`, '/v', 'UniNote Trial.File').status, 0);
  assert.ok(existsSync(path.join(data, 'IndexedDB')) && readFileSync(path.join(data, 'window.json')));
  console.log('Removed, and the library stays');
});
