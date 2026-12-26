import { devices, type Page } from '@playwright/test';
import { expect, expectAccessible, firstRun, test } from './helpers';

/** What Chrome gives a page that can be installed. A test browser never does by itself. */
const offer = (page: Page, outcome: 'accepted' | 'dismissed') => page.evaluate((outcome) => {
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt: async () => void Object.assign(window, { asked: true }), userChoice: Promise.resolve({ outcome }),
  });
  dispatchEvent(event);
  return event.defaultPrevented;
}, outcome);

test.describe('on Android', () => {
  test.use({ userAgent: devices['Pixel 7'].userAgent, viewport: { width: 360, height: 800 } });
  test('offers to install once, and then only in Settings', async ({ page }) => {
    await firstRun(page, ['COMPX101']);
    await page.goto('/app/');
    await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
    const card = page.getByRole('heading', { name: 'Install UniNote' });
    await expect(card).toBeHidden();
    // Keeps the browser's own bar away.
    expect(await offer(page, 'dismissed')).toBe(true);
    await expect(card).toBeVisible();
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Not now' }).click();
    await expect(card).toBeHidden();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
    await offer(page, 'accepted');
    await expect(card).toBeHidden();
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('button', { name: 'Install UniNote' }).click();
    expect(await page.evaluate(() => (window as { asked?: boolean }).asked)).toBe(true);
    await expect(page.getByText('This browser is not offering to install UniNote now.', { exact: false })).toBeVisible();
  });
});

test.describe('on an iPhone', () => {
  test.use({ userAgent: devices['iPhone 14'].userAgent });
  test('gives the steps, and says that the app starts empty', async ({ page }) => {
    await firstRun(page, ['COMPX101']);
    await page.goto('/app/');
    await expect(page.getByRole('heading', { name: 'Add UniNote to your Home Screen' })).toBeVisible();
    await expect(page.getByText('It starts empty', { exact: false })).toBeVisible();
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Got it' }).click();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Add UniNote to your Home Screen' })).toBeHidden();
    await page.goto('/app/settings#install');
    await expect(page.getByText('tap Add to Home Screen', { exact: false })).toBeVisible();
  });
});
