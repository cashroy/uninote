import type { Page } from '@playwright/test';
import { expect, firstRun, isPhone, test } from './helpers';

/** The offline copy is there, and this page is already served by it. */
async function saved(page: Page) {
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 30_000 }).toBe(true);
}
const h1 = (page: Page, name: string | RegExp) => expect(page.getByRole('heading', { level: 1, name })).toBeVisible();

test.describe('without a connection', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Safari\'s engine on Windows does not start again offline in a test');
  test.beforeEach(() => test.setTimeout(60_000));

  test('every main screen opens on the very first visit, without having been opened before', async ({ page, context }) => {
    await firstRun(page, ['COMPX101'], '3');
    await saved(page);
    await context.setOffline(true);
    const place = (name: string) => page.getByRole('link', { name, exact: true }).filter({ visible: true }).first().click();
    for (const tab of ['Files', 'Study', 'Grades', 'Overview']) {
      await page.getByRole('navigation', { name: 'COMPX101' }).getByRole('link', { name: tab }).click();
      await expect(page.getByRole('navigation', { name: 'COMPX101' }).getByRole('link', { name: tab })).toHaveAttribute('aria-current', 'page');
    }
    await place('Plan');
    await h1(page, 'Plan');
    await place('Study');
    await h1(page, 'Study');
    await place('Today');
    await h1(page, 'Today');
    await page.getByRole('button', { name: 'Settings' }).click();
    await h1(page, 'Settings');
    await expect(page.getByRole('heading', { name: 'About' })).toBeVisible();
    await expect(page.getByText('Lucide, ISC licence')).toBeVisible();
    // Each of the things to add that work without a connection.
    if (isPhone(page)) for (const [entry, shows] of [['Note', 'COMPX101'], ['Flashcards', 'New flashcards']] as const) {
      await place('Today');
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      await page.getByRole('dialog').getByRole('button', { name: entry, exact: true }).click();
      await expect(page.getByRole('dialog').getByText('COMPX101')).toBeVisible();
      await page.getByRole('dialog').getByRole('button', { name: /COMPX101/ }).click();
      if (entry === 'Note') {
        await expect(page.getByRole('textbox').first()).toBeVisible();
        await page.goBack();
      } else {
        await expect(page.getByRole('heading', { name: shows })).toBeVisible();
        await page.getByRole('button', { name: 'Cancel' }).click();
      }
    }
  });

  test('every address opens after the app was closed', async ({ page, context }) => {
    await firstRun(page, ['COMPX101'], '3');
    const paper = new URL(page.url()).pathname;
    await saved(page);
    await context.setOffline(true);
    for (const [path, name] of [
      ['/app/', 'Today'], ['/app/plan', 'Plan'], ['/app/study', 'Study'], ['/app/papers/all', 'All papers'], ['/app/papers/deleted', 'Recently deleted'], ['/app/settings', 'Settings'],
      ['/app/focus', /./], ['/app/ask', /./], [paper, 'COMPX101'], [`${paper}/files`, 'COMPX101'], [`${paper}/study`, 'COMPX101'], [`${paper}/grades`, 'COMPX101'],
    ] as const) {
      await page.goto(path);
      await h1(page, name);
      await expect(page.getByText('This page stopped working')).toHaveCount(0);
    }
    // A shared link needs a connection, and says so.
    await page.goto(`/app/shared#${'a'.repeat(22)}`);
    await expect(page.getByText('You are offline.', { exact: false })).toBeVisible();
  });
});

test('a full device says so, and keeps what was typed', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chrome lets a test fill the device');
  await firstRun(page, ['COMPX101'], '3');
  await saved(page);
  if (isPhone(page)) {
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Note', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: /COMPX101/ }).click().catch(() => undefined);
  } else await page.getByRole('button', { name: 'New note' }).click();
  const text = page.getByRole('textbox', { name: 'Note' }).last();
  await text.click();
  await page.keyboard.type('Before it was full.');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  const chrome = await page.context().newCDPSession(page);
  const { usage } = await chrome.send('Storage.getUsageAndQuota', { origin: new URL(page.url()).origin });
  await chrome.send('Storage.overrideQuotaForOrigin', { origin: new URL(page.url()).origin, quotaSize: Math.floor(usage / 2) });
  await page.keyboard.type(' After it was full.');
  await expect(page.getByText(/not saved|could not be saved|full/i).first()).toBeVisible({ timeout: 15_000 });
  await chrome.send('Storage.overrideQuotaForOrigin', { origin: new URL(page.url()).origin });
  await expect(page.getByText('Saved', { exact: true })).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect(page.getByText('Before it was full. After it was full.')).toBeVisible();
});
