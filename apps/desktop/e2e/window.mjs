// The feel of a desktop app: the window comes back where it was, files open with it, and the menu does what it says.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { APP, begin, count, open, shot, test } from './app.mjs';

const has = async (page, table, n) => {
  for (let i = 0; i < 80; i++) {
    if ((await count(page, table)) === n) return;
    await page.waitForTimeout(100);
  }
  assert.equal(await count(page, table), n);
};

await test('Window, files and menu', async (folder, after) => {
  const data = path.join(folder, 'data');
  const [one, two] = ['Opened first.txt', 'Opened later.txt'].map((name) => path.join(folder, name));
  writeFileSync(one, 'The first file');
  writeFileSync(two, 'The second file');

  // Opened with a file before there is any paper to put it in. It waits.
  let { running, page } = await open(data, {}, [one]);
  after(() => running.close());
  await begin(page);
  const pick = async () => page.getByRole('dialog').getByText('COMPX101').click();
  await pick();
  await has(page, 'items', 1);

  // A second start hands its file to the window that is open, and goes away.
  const electron = await running.evaluate(() => process.execPath);
  const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env;
  const second = spawn(electron, [APP, two], { env: { ...env, UNINOTE_USER_DATA: data }, stdio: 'ignore' });
  assert.equal(await new Promise((ok) => second.once('exit', ok)), 0);
  await has(page, 'items', 2);

  const press = (label) => running.evaluate(({ Menu }, wanted) => {
    const find = (items) => items.flatMap((i) => [i, ...(i.submenu ? find(i.submenu.items) : [])]);
    find(Menu.getApplicationMenu().items).find((i) => i.label === wanted).click();
  }, label);
  for (const [label, heading] of [['Plan', 'Plan'], ['Study', 'Study'], ['Settings', 'Settings'], ['Connect Moodle (Beta)', /Connect Moodle/]]) {
    await press(label);
    await page.getByRole('heading', { level: 1, name: heading }).waitFor();
  }
  await press('Today');
  await press('New note');
  await page.waitForURL(/\/items\//).catch(async () => assert.ok(await page.getByRole('dialog').isVisible()));
  await page.goto('app://uninote/app/settings#computer');
  await page.getByText('This copy does not update itself.').waitFor();
  await shot(page, 'settings-computer');
  assert.equal(await running.evaluate(({ Menu }) => Menu.getApplicationMenu().items.length > 3), true);

  // A page may record sound and nothing else.
  const may = await page.evaluate(async () => {
    const ask = (wants) => navigator.mediaDevices.getUserMedia(wants).then((s) => (s.getTracks().forEach((t) => t.stop()), 'yes'), (e) => e.name);
    return { video: await ask({ video: true }), place: await new Promise((ok) => navigator.geolocation.getCurrentPosition(() => ok('yes'), () => ok('no'))) };
  });
  assert.notEqual(may.video, 'yes');
  assert.equal(may.place, 'no');

  await running.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ x: 80, y: 60, width: 910, height: 700 }));
  await page.waitForTimeout(900);
  const items = await count(page, 'items');
  const bounds = () => running.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getNormalBounds());
  const seen = [];
  for (let i = 0; i < 3; i++) {
    await running.close();
    ({ running, page } = await open(data));
    seen.push(await bounds());
  }
  // Screens set to 125% or 150% round a few pixels the first time. It must not go on growing.
  assert.deepEqual(seen[1], seen[0]);
  assert.deepEqual(seen[2], seen[0]);
  for (const [k, v] of Object.entries({ x: 80, y: 60, width: 910, height: 700 })) assert.ok(Math.abs(seen[0][k] - v) <= 8, `${k}: ${seen[0][k]}`);
  assert.equal(await count(page, 'items'), items);

  // Closing in the middle of something asks first.
  await running.evaluate(({ dialog }) => {
    globalThis.asked = 0;
    dialog.showMessageBoxSync = () => (globalThis.asked++, 0);
  });
  await page.evaluate(() => window.uninote.setBusy('importing'));
  await page.waitForTimeout(100);
  await running.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  assert.deepEqual(await running.evaluate(({ BrowserWindow }) => [globalThis.asked, BrowserWindow.getAllWindows().length]), [1, 1]);
  await page.evaluate(() => window.uninote.setBusy(null));
});
