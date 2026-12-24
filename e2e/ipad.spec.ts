import type { Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { DEV, expect, expectAccessible, expectNoSideScroll, firstRun, test } from './helpers';
import { labDocx, lecturePdf, longPdf, type Sample, slidesPptx } from './samples';

test.describe.configure({ timeout: 45_000 });

const main = (page: Page) => page.getByRole('main');
async function add(page: Page, ...files: Sample[]) {
  await page.locator('input[aria-label="Files to add"]').first().setInputFiles(files);
  const tray = page.getByRole('region', { name: 'Files being added' });
  await expect(tray.getByRole('status')).toHaveText(files.length === 1 ? 'Added 1 file' : `Added ${files.length} files`);
}
const closeTray = (page: Page) => page.getByRole('region', { name: 'Files being added' }).getByRole('button', { name: 'Close' }).click();

/** Controls smaller than a fingertip. A small control inside a larger label, or with a larger invisible area, is fine. */
const small = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, summary')].flatMap((el) => {
      // The skip link is for keyboards.
      if (el.textContent === 'Skip to content' || !el.checkVisibility({ visibilityProperty: true }) || el.closest('.note-text p, .textLayer, [data-paper], .annotationLayer')) return [];
      const spread = getComputedStyle(el, '::after');
      if (spread.position === 'absolute' && spread.content !== 'none') return [];
      const { width, height } = (el.closest('label') ?? el).getBoundingClientRect();
      if (!width || width <= 1 || (width >= 43.5 && height >= 43.5)) return [];
      return [`${el.tagName.toLowerCase()} "${el.getAttribute('aria-label') ?? el.textContent!.trim().slice(0, 30)}" ${Math.round(width)}x${Math.round(height)}`];
    }),
  );

for (const [name, width, height] of [['upright', 820, 1180], ['on its side', 1180, 820]] as const) {
  test.describe(`iPad ${name}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });

    test('every control is big enough for a finger', async ({ page }, info) => {
      test.skip(info.project.name === 'desktop', 'The size is set here, so once in Chrome and once in Safari\'s engine is enough');
      await firstRun(page, ['COMPX203', 'PSYCH101'], '5');
      const check = async (where: string) => {
        // Things that are still growing into place measure small.
        await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished)));
        expect.soft(await small(page), where).toEqual([]);
        await expectNoSideScroll(page);
      };
      await add(page, lecturePdf(), slidesPptx(), labDocx());
      await check('adding files');
      await closeTray(page);
      await check('paper');
      const paper = page.url();
      await page.getByRole('link', { name: 'Files', exact: true }).click();
      await expect(page.getByLabel('Sort')).toBeVisible();
      await page.getByRole('button', { name: /^More for Lab/ }).click();
      await check('files, with a menu open');
      await page.getByRole('menuitem', { name: 'Select' }).click();
      await check('choosing files');
      await page.getByRole('button', { name: 'Move or change type' }).click();
      await check('moving');
      await page.keyboard.press('Escape');
      await page.goto('/app/papers/deleted');
      await expect(page.getByRole('heading', { name: 'Recently deleted' })).toBeVisible();
      await check('recently deleted');

      await page.goto(paper);
      await main(page).getByRole('link', { name: /Graph algorithms/ }).click();
      await expect(page.locator('.textLayer').first()).toBeAttached();
      await check('PDF');
      await page.getByRole('button', { name: 'Find' }).click();
      await check('finding in a PDF');
      await page.getByRole('button', { name: /^(Close|Stop)/ }).first().click();
      await page.getByRole('button', { name: 'Note beside this' }).click();
      await page.getByRole('textbox', { name: 'Title' }).fill('Beside');
      await page.getByRole('textbox', { name: 'Note' }).last().click();
      await page.keyboard.type('[] try this');
      await check('note beside a PDF');
      await expectAccessible(page);
    });
  });
}

test.describe('drawing on pages', () => {
  // The slot is filled from outside, as milestone 12 will do, which only the development server allows.
  const file = `/app/@fs/${fileURLToPath(new URL('./pageOverlay.tsx', import.meta.url)).replaceAll('\\', '/').replace(/^\//, '')}`;
  async function start(page: Page, sample: Sample) {
    await page.goto(`${DEV}/app/`);
    await page.getByRole('textbox', { name: 'Paper 1' }).fill('COMPX203');
    await page.getByRole('button', { name: /^Start with/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'COMPX203' })).toBeVisible();
    await page.evaluate(async (from) => {
      const { PAGE_OVERLAYS } = (await import('/app/src/app/features.ts' as string)) as { PAGE_OVERLAYS: object[] };
      PAGE_OVERLAYS.push({ load: () => import(from) });
    }, file);
    await add(page, sample);
    await closeTray(page);
    await main(page).getByRole('link', { name: sample.name.replace(/\.\w+$/, '') }).click();
    await expect(page.getByTestId('box-1')).toBeVisible();
  }
  const log = (page: Page) => page.getByTestId('overlay-log').textContent();
  /** How far the overlay of page 1 is from the page itself, on its worst side. */
  const gap = (page: Page, source: string) =>
    page.evaluate((s) => {
      const [a, b] = [document.querySelector(s)!, document.querySelector('[data-overlay-page="1"]')!].map((e) => e.getBoundingClientRect());
      return Math.max(Math.abs(a!.left - b!.left), Math.abs(a!.top - b!.top), Math.abs(a!.right - b!.right), Math.abs(a!.bottom - b!.bottom));
    }, source);

  for (const [kind, sample, source, size] of [
    ['a PDF', longPdf(30), '.pdfViewer .page', '595x842'],
    ['slides', slidesPptx(), '[data-paper]', '960x540'],
  ] as const) {
    test(`stays on the pages of ${kind} through zoom, resizing and scrolling`, async ({ page }) => {
      await start(page, sample);
      expect(await page.locator('[data-overlay-page="1"] svg').getAttribute('data-size')).toBe(size);
      expect(await gap(page, source)).toBeLessThan(1);

      // A press lands on the same place of the page at any size.
      const press = async () => {
        const box = (await page.getByTestId('box-1').boundingBox())!;
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      };
      await press();
      await page.getByRole('button', { name: 'Larger' }).click();
      await expect.poll(() => log(page)).toContain('zoomed 1');
      await expect.poll(() => gap(page, source)).toBeLessThan(1);
      await page.waitForTimeout(500);
      expect(await gap(page, source)).toBeLessThan(1);
      await page.getByTestId('box-1').scrollIntoViewIfNeeded();
      await press();
      const at = (await page.getByTestId('dot').evaluateAll((all) => all.map((d) => [Number(d.getAttribute('cx')), Number(d.getAttribute('cy'))])));
      expect(at).toHaveLength(2);
      for (const [x, y] of at) {
        expect(Math.abs(x! - 200)).toBeLessThan(2);
        expect(Math.abs(y! - 250)).toBeLessThan(2);
      }

      const { width, height } = page.viewportSize()!;
      await page.setViewportSize({ width: width - 40, height });
      await page.waitForTimeout(400);
      expect(await gap(page, source)).toBeLessThan(1);

      if (kind === 'a PDF') {
        await page.getByRole('textbox', { name: 'Page, of 30' }).fill('20');
        await page.keyboard.press('Enter');
        await expect(page.getByTestId('box-20')).toBeVisible();
        await expect.poll(() => log(page)).toContain('hidden 1');
        expect(await page.locator('[data-overlay-page]').count()).toBeLessThan(8);
        await page.getByRole('textbox', { name: 'Page, of 30' }).fill('1');
        await page.keyboard.press('Enter');
        await expect(page.getByTestId('dot')).toHaveCount(2);
      }
    });
  }
});
