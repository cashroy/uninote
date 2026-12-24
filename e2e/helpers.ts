import AxeBuilder from '@axe-core/playwright';
import { type ConsoleMessage, expect, type Page, test as base } from '@playwright/test';

/** Fails a test when the page logs an error, which includes anything the security policy blocks. */
/**
 * Settings and recordings look for the speech models. A copy made without `npm run models`, such as GitHub's, does not
 * have them. The app then says so, and the browser logs the 404 as an error.
 */
export const isMissingModel = (m: ConsoleMessage) => m.location().url.includes('/app/models/') && m.text().includes('404');

export const test = base.extend<{ noErrors: void }>({
  noErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => m.type() === 'error' && !isMissingModel(m) && errors.push(m.text()));
      await use();
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

export const DEV = `http://localhost:${process.env.UNINOTE_DEV_PORT ?? '5173'}`;
/** Handwriting has a button on a paper, and is in the + menu on a phone. */
export async function newHandwriting(page: Page) {
  if (isPhone(page)) {
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByRole('dialog', { name: 'Add' }).getByRole('button', { name: /^Handwriting/ }).click();
  } else await page.getByRole('main').getByRole('button', { name: 'Handwriting' }).first().click();
}
export const isPhone = (page: Page) => page.viewportSize()!.width < 760;

export async function firstRun(page: Page, names: string[], week?: string, site = '') {
  await page.goto(`${site}/app/`);
  await expect(page.getByRole('heading', { name: 'What are you taking?' })).toBeVisible();
  for (const [i, name] of names.entries()) await page.getByRole('textbox', { name: `Paper ${i + 1}` }).fill(name);
  if (week) await page.getByLabel('Which week of classes is it?').selectOption(week);
  await page.getByRole('button', { name: /^Start with/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: names[0]! })).toBeVisible();
}

export async function seedDemo(page: Page) {
  await page.goto(`${DEV}/app/`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.evaluate(() => void (window as unknown as { uninoteDev: { seed(): void } }).uninoteDev.seed());
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
}

export async function expectAccessible(page: Page) {
  // Colours are measured, so let things finish fading in. One that is replaced halfway counts as finished.
  await page.evaluate(() => Promise.allSettled(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished)));
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

export async function expectNoSideScroll(page: Page) {
  // Not innerWidth: a phone zooms out to fit wide content, which would hide the problem.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
}
