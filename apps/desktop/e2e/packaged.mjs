// Opens the finished app, the way it goes out, and looks inside. Nothing is installed. It gets a data folder, a version 1
// folder and a home for updates of its own, so it stays away from a UniNote that is on this computer.
//
//   node apps/desktop/e2e/packaged.mjs [folder with the build] [--portable]
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { count, test } from './app.mjs';
import { startCopy, stopCopies, until } from './installer.mjs';
import { library, print } from './v1-library.mjs';

const args = process.argv.slice(2);
const portable = args.includes('--portable');
const release = path.resolve(args.find((a) => !a.startsWith('--')) ?? fileURLToPath(new URL('../release', import.meta.url)));
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const mac = process.platform === 'darwin';
const exe = path.join(release, portable ? `UniNote-Portable-${version}.exe` : mac ? 'mac-universal/UniNote.app/Contents/MacOS/UniNote' : 'win-unpacked/UniNote.exe');

await test(`The finished app, ${portable ? 'portable' : 'unpacked'}`, async (folder, after) => {
  const old = path.join(folder, 'UniNote');
  mkdirSync(old);
  library(old, 5);
  const before = print(path.join(old, 'library'));
  const { ELECTRON_RUN_AS_NODE: _, ...inherited } = process.env;
  const env = { ...inherited, UNINOTE_USER_DATA: path.join(folder, 'data'), UNINOTE_V1_FOLDER: old, LOCALAPPDATA: path.join(folder, 'local') };
  after(stopCopies);

  let { page, close } = await startCopy(exe, env);
  await page.waitForSelector('h1');
  assert.equal(new URL(page.url()).origin === 'null' ? page.url().slice(0, 13) : new URL(page.url()).origin, 'app://uninote');
  assert.equal(await page.evaluate(() => window.uninote.version), version);
  for (const file of ['licences.txt', 'models/LICENCES.txt']) assert.equal(await page.evaluate((f) => fetch(`/app/${f}`).then((r) => r.status), file), 200, `${file} is missing`);
  await page.getByRole('heading', { name: 'Your old library is on this computer' }).waitFor();
  await page.getByRole('button', { name: 'Bring it over' }).click();
  await page.getByRole('button', { name: 'Bring it all over' }).click();
  await page.getByRole('heading', { name: 'Your library is here' }).waitFor({ timeout: 60_000 });
  const items = await count(page, 'items');
  assert.ok(items > 0);
  await close();
  assert.equal(print(path.join(old, 'library')), before, 'the version 1 library was changed');

  ({ page, close } = await startCopy(exe, env));
  await until('the library', async () => (await count(page, 'items')) === items, 20);
  console.log(`Version ${version}: opened, took over a version 1 library, and kept it after a restart`);
  await close();
});
