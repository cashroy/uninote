import type { Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { readFile } from 'node:fs/promises';
import { expect as within, expectAccessible, expectNoSideScroll, firstRun, isPhone, test } from './helpers';
import { longPdf, makePdf, type Sample, slidesPptx } from './samples';
import { draw, line, ring, saved, startWriting, type Xy } from './writing';

/**
 * Writing on PDFs and slides, reading handwriting, ink that is tied to a recording, and cards from tape. A pencil is made
 * up of events: no real one was used. Reading uses the pretend model behind the real Worker code, like ai.spec.ts.
 */
const SITE = `http://localhost:${process.env.UNINOTE_SYNC_PORT ?? '5182'}`;
const expect = within.configure({ timeout: 20_000 });
test.use({
  actionTimeout: 20_000,
  launchOptions: async ({ browserName }, use) => use(browserName === 'chromium' ? { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } : {}),
});
test.beforeEach(({ browserName }) => test.setTimeout(browserName === 'webkit' ? 180_000 : 60_000));

const main = (page: Page) => page.getByRole('main');
const dialog = (page: Page) => page.getByRole('dialog');
const tools = (page: Page) => page.getByRole('toolbar', { name: 'Writing tools' });

async function addFile(page: Page, file: Sample) {
  if (isPhone(page)) {
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await dialog(page).getByRole('button', { name: /^File/ }).click();
  }
  const picking = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: isPhone(page) ? 'Choose files or photos' : 'Add files' }).click();
  await (await picking).setFiles(file);
  const tray = page.getByRole('region', { name: 'Files being added' });
  await expect(tray.getByRole('status')).toHaveText('Added 1 file');
  await tray.getByRole('button', { name: 'Close' }).click();
}
async function openFile(page: Page, file: Sample, site = '') {
  await firstRun(page, ['COMPX203'], '4', site);
  await addFile(page, file);
  await main(page).getByRole('link', { name: file.name.replace(/\.\w+$/, '') }).first().click();
  await expect(page.getByRole('button', { name: 'Write on this' })).toBeVisible();
}
async function writeOn(page: Page) {
  await page.getByRole('button', { name: 'Write on this' }).click();
  await expect(tools(page)).toBeVisible();
  await expect(page.locator('[data-surface] canvas').first()).toBeVisible();
  await page.waitForTimeout(600);
}
async function more(page: Page, entry: string | RegExp) {
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: entry }).click();
}
/** Where the page's middle is, whatever the window. */
async function middle(page: Page): Promise<Xy> {
  const box = (await page.locator('[data-surface]').first().boundingBox())!;
  return [box.x + box.width / 2, box.y + Math.min(box.height / 2, 300)];
}
const put = (page: Page, at: Xy[], o = {}) => draw(page, at, { by: 0, ...o });

test('writes on a PDF, shows it while reading, and exports a marked-up copy', async ({ page }) => {
  await openFile(page, longPdf(6));
  await writeOn(page);
  const [x, y] = await middle(page);
  await put(page, ring(x, y, 50));
  await put(page, line(x - 80, y + 90, x + 80, y + 90));
  await saved(page);
  await expectAccessible(page);
  await expectNoSideScroll(page);

  await more(page, 'Export a marked-up PDF');
  const picking = page.waitForEvent('download');
  await dialog(page).getByRole('button', { name: /^(Export|Save|Make)/ }).last().click();
  const copy = await PDFDocument.load(await readFile((await (await picking).path())!));
  expect(copy.getPageCount()).toBe(6);

  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Done writing' }).click();
  await expect(page.locator('[data-ink-page] canvas').first()).toBeVisible();
});

/** Middles of the dark square printed on the page and of the blue ink, from a picture of the screen. */
async function spots(page: Page) {
  const shot = (await page.screenshot({ scale: 'css', caret: 'initial' })).toString('base64');
  return page.evaluate(async (data) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: 'image/png' }));
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [bitmap.width, bitmap.height];
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(bitmap, 0, 0);
    const d = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
    const box = () => ({ n: 0, x0: 1e9, y0: 1e9, x1: 0, y1: 0 });
    const [square, ink] = [box(), box()];
    for (let i = 0; i < d.length; i += 4) {
      const [r, g, b] = [d[i]!, d[i + 1]!, d[i + 2]!];
      // Between the tool bar and the bottom.
      const [x, y] = [(i / 4) % bitmap.width, Math.floor(i / 4 / bitmap.width)];
      if (y < 120 || y > bitmap.height - 90) continue;
      const to = r === g && g === b && r > 95 && r < 105 ? square : b > 150 && b > r + 70 ? ink : null;
      if (to) Object.assign(to, { n: to.n + 1, x0: Math.min(to.x0, x), y0: Math.min(to.y0, y), x1: Math.max(to.x1, x), y1: Math.max(to.y1, y) });
    }
    const middle = (s: typeof ink) => ({ n: s.n, x: (s.x0 + s.x1) / 2, y: (s.y0 + s.y1) / 2, size: s.x1 - s.x0 });
    return { square: middle(square), ink: middle(ink) };
  }, shot);
}
test.describe('in place', () => {
  // Safari's engine adds a style of its own for a screenshot, which the policy would block and log.
  test.use({ bypassCSP: true });
  for (const turned of [0, 90]) {
    test(`ink stays on what it was drawn on, at any zoom, on a page turned ${turned}`, async ({ page }) => {
      const [w, h] = [150, 200];
      const grey = new Uint8Array(w * h).fill(245);
      for (let y = 40; y < 56; y++) for (let x = 60; x < 76; x++) grey[y * w + x] = 100;
      await openFile(page, { name: 'Target.pdf', mimeType: 'application/pdf', buffer: makePdf([{ image: { w, h, grey } }], turned ? { pageExtra: `/Rotate ${turned}` } : {}) });
      await writeOn(page);
      await page.getByRole('button', { name: 'Pen, blue' }).click();
      const before = await spots(page);
      expect(before.square.n).toBeGreaterThan(50);
      await put(page, ring(before.square.x, before.square.y, before.square.size));
      await saved(page);
      const near = async (what: string) => {
        const { square, ink } = await spots(page);
        expect(ink.n, what).toBeGreaterThan(20);
        expect(Math.abs(ink.x - square.x), `${what}, across`).toBeLessThan(square.size * 0.12 + 1);
        expect(Math.abs(ink.y - square.y), `${what}, down`).toBeLessThan(square.size * 0.12 + 1);
        expect(Math.abs(ink.size / square.size - 2), `${what}, size`).toBeLessThan(0.4);
      };
      await near('writing');
      await page.getByRole('button', { name: 'Done writing' }).click();
      await expect(page.locator('[data-ink-page] canvas').first()).toBeVisible();
      await page.waitForTimeout(800);
      await near('reading');
      await page.keyboard.press('ControlOrMeta+-');
      await page.waitForTimeout(800);
      await near('reading, smaller');
    });
  }
});

test('writes on slides, from the keyboard too', async ({ page }) => {
  await openFile(page, slidesPptx());
  await page.keyboard.press('w');
  await expect(tools(page)).toBeVisible();
  await page.waitForTimeout(800);
  const [x, y] = await middle(page);
  await put(page, ring(x, y, 30));
  await saved(page);
  await page.getByRole('button', { name: 'Done writing' }).click();
  await expect(page.locator('[data-ink-page] canvas').first()).toBeVisible();
});

test('makes cards from tape once, and each leads back to its page', async ({ page }) => {
  await firstRun(page, ['COMPX203'], '4');
  await startWriting(page, 'Heaps');
  const [x, y] = await middle(page);
  await put(page, line(x - 60, y, x + 60, y));
  await page.keyboard.press('a');
  await put(page, line(x - 90, y, x + 90, y));
  await saved(page);
  for (const said of ['1 card added', 'No new cards. This one was already there']) {
    await more(page, 'Make cards from tape');
    await expect(dialog(page)).toContainText('Each strip of tape becomes a card');
    await expectAccessible(page);
    await dialog(page).getByRole('button', { name: 'Make 1 card' }).click();
    await expect(page.getByText(said, { exact: true })).toBeVisible();
  }
  await page.getByRole('button', { name: 'Open', exact: true }).last().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Heaps, from tape' })).toBeVisible();
  await expect(main(page).getByRole('img', { name: /with tape over the answer/ })).toBeVisible();
  await expectNoSideScroll(page);
  await main(page).getByRole('link', { name: /^Heaps, page 1/ }).first().click();
  await expect(tools(page)).toBeVisible();
});

test('reads handwriting after asking, finds it from search, and reads it only once', async ({ page }) => {
  await firstRun(page, ['COMPX203'], '4', SITE);
  const back = page.url();
  await page.goto(`${SITE}/app/settings#account`);
  await page.getByRole('button', { name: /^Sign in/ }).click();
  await page.getByLabel('Email').fill(`student-${Math.random().toString(36).slice(2, 10)}@example.com`);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('Up to date')).toBeVisible();
  await page.goto(back);
  await startWriting(page, 'Notes by hand');
  const [x, y] = await middle(page);
  for (let i = 0; i < 5; i++) await put(page, ring(x - 80 + i * 35, y, 12));
  await saved(page);
  const sent: string[] = [];
  page.on('request', (r) => r.url().endsWith('/api/ai/generate') && sent.push(r.postData() ?? ''));
  await more(page, 'Handwriting to text');
  await expect(dialog(page)).toBeVisible();
  expect(sent).toEqual([]);
  const agree = page.getByRole('button', { name: 'Agree and continue' });
  await agree.click();
  expect(sent).toEqual([]);
  await dialog(page).getByRole('button', { name: 'Read this page' }).click();
  await expect(dialog(page).getByRole('textbox', { name: /^Words on/ })).toHaveValue(/stand in for the writing/);
  expect(sent).toHaveLength(1);
  // Neither the title nor who it is.
  expect(sent[0]).not.toMatch(/Notes by hand|@example/);
  await expectAccessible(page);
  await page.keyboard.press('Escape');

  // Found from the search bar, and marked on the page.
  await page.getByRole('button', { name: /^Back to/ }).click();
  if (isPhone(page)) await page.getByRole('button', { name: 'Search' }).click();
  await page.getByRole('combobox', { name: 'Ask, find or drop a file' }).last().fill('stand in for the writing');
  await page.getByRole('option', { name: /Notes by hand/ }).first().click();
  await expect(tools(page)).toBeVisible();
  await expect(page.locator('[data-mark]').first()).toBeVisible();
  // Nothing changed, so there is nothing to read again.
  await more(page, 'Handwriting to text');
  await expect(dialog(page).getByRole('textbox', { name: /^Words on/ })).toBeVisible();
  await expect(dialog(page).getByRole('button', { name: 'Read this page' })).toBeHidden();
  expect(sent).toHaveLength(1);
});

test('ties writing to a recording and plays from it', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'This engine has no pretend microphone');
  await firstRun(page, ['BIOL101']);
  await startWriting(page, 'Cells');
  const url = page.url();
  await page.goBack();
  if (isPhone(page)) {
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await dialog(page).getByRole('button', { name: /^Record/ }).click();
  } else await main(page).getByRole('button', { name: /^Record/ }).first().click();
  await dialog(page).getByRole('button', { name: 'Start recording' }).click();
  await page.getByRole('button', { name: 'Back, and keep recording' }).click();
  await main(page).getByRole('link', { name: 'Cells' }).first().click();
  await expect(tools(page)).toBeVisible();
  expect(page.url()).toContain(new URL(url).pathname);
  await page.waitForTimeout(2500);
  const [x, y] = await middle(page);
  await put(page, ring(x, y, 40));
  await saved(page);
  await page.getByRole('button', { name: /Stop/ }).filter({ visible: true }).first().click();
  await page.waitForTimeout(1500);
  await page.goto(url);
  await expect(tools(page)).toBeVisible();
  await more(page, 'Listen and replay');
  const bar = page.getByRole('region', { name: 'Listen' });
  await expect(bar.getByRole('slider', { name: 'Position' })).toBeVisible();
  await expectAccessible(page);
  await expectNoSideScroll(page);
  await page.keyboard.press('Escape');
  await expect(bar).toBeHidden();
});

test('works offline, and tape lifts from the keyboard while reading', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'Safari\'s engine on Windows does not start again offline in a test');
  await openFile(page, longPdf(3));
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  await context.setOffline(true);
  await writeOn(page);
  const [x, y] = await middle(page);
  await page.keyboard.press('a');
  await put(page, line(x - 60, y, x + 60, y));
  await saved(page);
  await page.getByRole('button', { name: 'Done writing' }).click();
  await page.reload();
  const strip = page.getByRole('button', { name: 'Tape 1, covering something' });
  await strip.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Tape 1, lifted' })).toBeFocused();
  await expectAccessible(page);
});
