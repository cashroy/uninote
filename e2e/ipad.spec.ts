import type { Page } from '@playwright/test';
import { expect, expectNoSideScroll, firstRun, test } from './helpers';

// Every window size an iPad can give the app: full screen both ways, Split View and Slide Over.
const SIZES = [[320, 1080], [375, 1024], [507, 1180], [639, 1024], [694, 1024], [820, 1180], [981, 1024], [1180, 820], [1366, 1024]] as const;

/** Things a finger is meant to press that are smaller than 44 px. A row's link counts as its whole row. */
const small = (page: Page) => page.evaluate(() =>
  [...document.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [role=menuitem]')].flatMap((e) => {
    const target = e.matches('input[type=radio], input[type=checkbox], input[type=color], input[type=file]') ? e.closest('label') ?? e : e;
    const cover = getComputedStyle(target, '::after');
    const box = (cover.position === 'absolute' && cover.content !== 'none' ? target.closest('li') ?? target : target).getBoundingClientRect();
    if (!box.width || !box.height || box.bottom < 0 || getComputedStyle(target).visibility === 'hidden' || e.closest('[inert]')) return [];
    return box.height < 43.5 || box.width < 43.5 ? [`${e.getAttribute('aria-label') ?? e.textContent} ${Math.round(box.width)}x${Math.round(box.height)}`] : [];
  }));

test('every screen fits every iPad window size, with room for a finger', async ({ page }) => {
  test.skip(!(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)), 'Only for fingers');
  await firstRun(page, ['COMPX101', 'STATS111', 'MATHS101'], '6');
  const paper = page.url();
  await page.getByRole('main').getByRole('button', { name: 'Handwriting' }).first().click();
  await page.getByRole('button', { name: 'Start writing' }).click();
  await expect(page.getByRole('toolbar', { name: 'Writing tools' })).toBeVisible();
  const notebook = page.url();
  for (const url of ['/app/', paper, `${paper}/files`, '/app/papers/all', '/app/plan', '/app/study', '/app/settings', notebook]) {
    await page.goto(url);
    await expect(page.getByRole('heading', { level: 1 })).toBeAttached();
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      await expectNoSideScroll(page);
      expect(await small(page), `${url} at ${width}`).toEqual([]);
    }
  }
});

test('a trackpad and keyboard move around a page of writing', async ({ page, browserName, isMobile }) => {
  test.skip(browserName === 'webkit' && isMobile, 'This engine has no wheel when it acts as a phone or tablet.');
  await firstRun(page, ['COMPX101'], '6');
  await page.getByRole('main').getByRole('button', { name: 'Handwriting' }).first().click();
  await page.getByRole('button', { name: 'Start writing' }).click();
  await page.getByRole('button', { name: 'Put on the page' }).click();
  await page.getByRole('menuitem', { name: 'Page after this one' }).click();
  await expect(page.getByText('Page 2 of 2')).toBeVisible();
  await page.keyboard.press('Home');
  await expect(page.getByText('Page 1 of 2')).toBeVisible();
  await page.keyboard.press('End');
  await expect(page.getByText('Page 2 of 2')).toBeVisible();
  await page.mouse.move(200, 400);
  await page.mouse.wheel(0, -4000);
  await expect(page.getByText('Page 1 of 2')).toBeVisible();
  await page.keyboard.press('e');
  await expect(page.getByRole('button', { name: 'Eraser' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('o');
  await expect(page.getByRole('dialog', { name: 'Eraser' })).toBeVisible();
});
