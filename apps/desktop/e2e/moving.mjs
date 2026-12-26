// The move at launch: a copy of version 1 updates itself into version 2, which then finds the version 1 library.
// Needs a trial copy of version 1 with the trial name, id and update address, and with its data folder taken from
// TRIAL_V1_DATA. Use 1.17.1 (`git archive v1.17.1`), the newest one that people have. See plan/MOVING.md.
//
//   node apps/desktop/e2e/moving.mjs <version 1 trial installer> <folder of the version 2 trial>
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { shot, test } from './app.mjs';
import { installed, run, startCopy, stopCopies, until, updatesFrom, wait } from './installer.mjs';
import { library, print } from './v1-library.mjs';

const [first, next] = process.argv.slice(2);
assert.match(path.basename(first ?? ''), /^UniNote-Trial-Setup-1\./, 'Only a trial copy may be installed by a test');

const from = /-(1\.\d+\.\d+)\.exe$/.exec(first)[1];
await test('From version 1 to version 2', async (folder, after) => {
  const home = path.join(folder, 'app');
  const exe = path.join(home, 'UniNote Trial.exe');
  const old = path.join(folder, 'UniNote');
  mkdirSync(old);
  library(old, 10);
  const asked = [];
  const server = updatesFrom(next, asked);
  after(() => server.close());
  const { ELECTRON_RUN_AS_NODE: _, ...inherited } = process.env;
  const env = { ...inherited, TRIAL_V1_DATA: old, UNINOTE_V1_FOLDER: old, UNINOTE_USER_DATA: path.join(folder, 'data'), LOCALAPPDATA: path.join(folder, 'local') };

  assert.equal(run(first, `/D=${home}`), 0);
  after(() => {
    const remove = path.join(home, 'Uninstall UniNote Trial.exe');
    if (existsSync(remove)) run(remove, `_?=${home}`);
  });
  after(stopCopies);
  assert.ok(installed(from));
  let { page, close } = await startCopy(exe, env);
  await page.getByText('COMPX101').first().waitFor();
  // Version 1 looks by itself after a few seconds, and fetches it quietly.
  await until('version 1 to fetch version 2', () => asked.some((a) => a.includes('.exe')), 60);
  await page.getByText(/ready|restart/i).first().waitFor({ timeout: 90_000 });
  const before = print(path.join(old, 'library'));
  await close();
  await until('the installer', () => installed('2.0.'), 120);
  await wait(3000);
  assert.ok(!installed(from), 'version 1 is still listed as installed');

  ({ page, close } = await startCopy(exe, env));
  await page.getByRole('heading', { name: 'Your old library is on this computer' }).waitFor();
  assert.match(await page.evaluate(() => window.uninote.version), /^2\./);
  await shot(page, 'moving-welcome');
  await page.getByRole('button', { name: 'Bring it over' }).click();
  await page.getByRole('button', { name: 'Bring it all over' }).click();
  await page.getByRole('heading', { name: 'Your library is here' }).waitFor({ timeout: 60_000 });
  assert.equal(print(path.join(old, 'library')), before, 'the version 1 library was changed');
  await close();
});
