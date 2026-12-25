// The keyboard shortcuts of the menu, pressed in the window itself, and words typed just before the window closes.
import assert from 'node:assert/strict';
import path from 'node:path';
import { begin, open, shot, test } from './app.mjs';

await test('Shortcuts, and closing while writing', async (folder, after) => {
  const data = path.join(folder, 'data');
  let { running, page } = await open(data);
  after(() => running.close());
  await begin(page);
  // Playwright's own keys go to the page only. These go through the window, as the student's do.
  const press = (key) => running.evaluate(({ BrowserWindow }, keyCode) => {
    const [win] = BrowserWindow.getAllWindows();
    win.focus();
    win.webContents.focus();
    const modifiers = [process.platform === 'darwin' ? 'meta' : 'control'];
    for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode, modifiers });
  }, key);
  for (const [key, address] of [['2', '/app/plan'], ['3', '/app/study'], ['1', '/app/'], [',', '/app/settings']]) {
    await press(key);
    await page.waitForURL(`app://uninote${address}`);
  }
  await press('n');
  await page.getByRole('dialog').waitFor();
  await shot(page, 'new-note');
  await page.getByRole('dialog').getByText('COMPX101').click();
  const editor = () => page.locator('[contenteditable=true]').first();
  await editor().click();
  await page.keyboard.type('Written just before closing.');
  await running.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await running.close().catch(() => undefined);

  ({ running, page } = await open(data));
  await page.getByRole('link', { name: 'COMPX101' }).first().click();
  await page.locator('a[href*="/items/"]').first().click();
  await editor().getByText('Written just before closing.').waitFor();
  assert.equal(await editor().innerText(), 'Written just before closing.');
});
