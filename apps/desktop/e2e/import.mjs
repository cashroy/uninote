// Brings over a made-up version 1 library: from the first screen, interrupted halfway, again, and from a chosen folder.
import assert from 'node:assert/strict';
import { mkdirSync, renameSync } from 'node:fs';
import path from 'node:path';
import { count, crash, open, shot, test } from './app.mjs';
import { library, print } from './v1-library.mjs';

const MANY = 150;

await test('Import from version 1', async (folder, after) => {
  const old = path.join(folder, 'old', 'UniNote');
  mkdirSync(old, { recursive: true });
  library(old, MANY);
  const before = print(old);
  const data = path.join(folder, 'data');
  const env = { UNINOTE_V1_FOLDER: old };

  let { running, page } = await open(data, env);
  after(() => running.close());
  await page.getByRole('heading', { name: 'Your old library is on this computer' }).waitFor();
  await shot(page, 'import-1-welcome');
  await page.getByRole('button', { name: 'Bring it over' }).click();
  await page.getByRole('heading', { name: 'Your version 1 library' }).waitFor();
  await page.getByText('Lost.pdf').first().waitFor();
  await shot(page, 'import-2-preview');
  await page.getByRole('button', { name: 'Bring it all over' }).click();
  await page.getByRole('heading', { name: 'Bringing it over' }).waitFor();
  // Cut off in the middle, as if the computer lost power.
  await page.waitForFunction(() => Number(/(\d+) of \d+/.exec(document.body.innerText)?.[1]) >= 20, null, { polling: 'raf' });
  await crash(running);

  ({ running, page } = await open(data, env));
  const carry = page.getByRole('button', { name: 'Carry on' });
  await carry.click();
  await page.getByRole('heading', { name: 'Carry on bringing it over' }).waitFor();
  await carry.click();
  await page.getByRole('heading', { name: 'Your library is here' }).waitFor({ timeout: 60_000 });
  await page.getByText('Lost.pdf').waitFor();
  await shot(page, 'import-4-done');
  assert.doesNotMatch(await page.evaluate(async () => JSON.stringify(await window.uninote.v1.look())), /secret|token/i);
  await page.getByRole('button', { name: 'Start using UniNote' }).click();
  await page.getByRole('heading', { name: 'COMPX101' }).waitFor();
  await shot(page, 'import-5-paper');
  const all = async () => ({ papers: await count(page, 'papers'), items: await count(page, 'items'), cards: await count(page, 'cards'), tasks: await count(page, 'tasks') });
  const first = await all();
  assert.deepEqual({ papers: first.papers, cards: first.cards }, { papers: 1, cards: 1 });
  assert.ok(first.items >= MANY + 2, `items: ${first.items}`);

  // Again, from a folder that was chosen by hand. Nothing may come twice.
  const moved = path.join(folder, 'backup');
  await running.close();
  assert.equal(print(old), before, 'the version 1 library was changed');
  renameSync(path.join(folder, 'old'), moved);
  ({ running, page } = await open(data, env));
  await page.goto('app://uninote/app/import');
  await page.getByRole('heading', { name: 'Nothing found from version 1' }).waitFor();
  await shot(page, 'import-6-none');
  await running.evaluate(({ dialog }, at) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [at] });
  }, moved);
  await page.getByRole('button', { name: 'Choose a folder' }).click();
  await page.getByRole('button', { name: 'Bring it all over' }).click();
  await page.getByRole('heading', { name: 'Everything was here already' }).waitFor({ timeout: 60_000 });
  assert.deepEqual(await all(), first);
});
