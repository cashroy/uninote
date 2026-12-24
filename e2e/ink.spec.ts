import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import type * as Ink from '../packages/ink/src/index';
import { DEV, expect, expectAccessible, expectNoSideScroll, firstRun, isPhone, newHandwriting, seedDemo, test } from './helpers';

/** The writing as it is in the database, read by the app's own code on the development server. */
interface Uninote {
  uninoteDev: { db: { items: { get(id: string): Promise<{ notebookId: string }> }; log: { since(n: number): Promise<unknown[]> }; applyChanges(c: unknown[]): Promise<unknown> } };
}
type Xy = [x: number, y: number];
const line = (x1: number, y1: number, x2: number, y2: number, n = 12): Xy[] => Array.from({ length: n + 1 }, (_, i) => [x1 + ((x2 - x1) * i) / n, y1 + ((y2 - y1) * i) / n]);
const ring = (cx: number, cy: number, r: number, n = 24): Xy[] => Array.from({ length: n + 1 }, (_, i) => [cx + r * Math.cos((i / n) * 6.3), cy + r * Math.sin((i / n) * 6.3)]);

async function startWriting(page: Page, title = 'Recursion, by hand') {
  await newHandwriting(page);
  await page.getByLabel('Title').fill(title);
  await page.getByRole('button', { name: 'Start writing' }).click();
  await expect(page.getByRole('toolbar', { name: 'Writing tools' })).toBeVisible();
  await expect(page.locator('[data-surface] canvas').first()).toBeVisible();
  await expect(page.getByText('Page 1 of 1')).toBeVisible();
}
/** The paper sits in the middle of a wide window, so places in these tests are moved over to it. */
const across = (page: Page) => (page.viewportSize()!.width > 1200 ? 300 : 0);
/** A pencil, as the browser reports one. Chrome and Safari's engine both take these. */
async function draw(page: Page, at: Xy[], { type = 'pen', hold = 0, by = across(page) } = {}) {
  const points = at.map(([x, y]): Xy => [x + by, y]);
  await page.evaluate(async ({ points, type, hold }) => {
    const target = document.elementFromPoint(...points[0]!)!;
    const send = (name: string, [clientX, clientY]: number[], down = true) =>
      target.dispatchEvent(new PointerEvent(name, { bubbles: true, cancelable: true, composed: true, pointerId: 7, pointerType: type, isPrimary: true, clientX, clientY, pressure: down ? 0.5 : 0, button: name === 'pointermove' ? -1 : 0, buttons: down ? 1 : 0 }));
    send('pointerdown', points[0]!);
    for (const p of points.slice(1)) {
      send('pointermove', p);
      await new Promise((r) => setTimeout(r, 4));
    }
    if (hold) await new Promise((r) => setTimeout(r, hold));
    send('pointerup', points.at(-1)!, false);
  }, { points, type, hold });
}
/** How much of the paper has ink on it, from the pixels themselves. */
const dark = (page: Page, box: { x: number; y: number; width: number; height: number }) =>
  page.evaluate(({ x, y, width, height }) => {
    let n = 0;
    for (const c of document.querySelectorAll<HTMLCanvasElement>('[data-surface] canvas')) {
      const r = c.getBoundingClientRect();
      if (!r.width || c.width < 10) continue;
      const k = c.width / r.width;
      const d = c.getContext('2d')!.getImageData((x - r.x) * k, (y - r.y) * k, width * k, height * k).data;
      for (let i = 0; i < d.length; i += 4) if (d[i + 3]! > 200 && d[i]! < 170 && d[i + 1]! < 170 && d[i + 2]! < 170) n++;
    }
    return n;
  }, { ...box, x: box.x + across(page) });
/** Saving waits a moment for the next stroke. */
const saved = (page: Page) => page.waitForTimeout(700);
const more = async (page: Page, name: string) => {
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name, exact: true }).click();
};
const wrote = { x: 90, y: 180, width: 220, height: 90 };

test('writes with a pencil, undoes, and keeps the page after a reload and offline', async ({ page, context }) => {
  await firstRun(page, ['COMPX101'], '6');
  await startWriting(page);
  expect(await dark(page, wrote)).toBe(0);
  await draw(page, line(100, 200, 300, 250));
  await expect.poll(() => dark(page, wrote)).toBeGreaterThan(100);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => dark(page, wrote)).toBe(0);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(() => dark(page, wrote)).toBeGreaterThan(100);
  await saved(page);
  await expect(page.getByText('Not saved yet')).toBeHidden();

  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).length))).reduce((a, b) => a + b, 0))).toBeGreaterThan(30);
  await page.reload();
  // Reloading again halfway would cut off files still loading, which counts as an error.
  await expect.poll(() => dark(page, wrote)).toBeGreaterThan(100);
  await context.setOffline(true);
  await page.reload();
  await expect.poll(() => dark(page, wrote)).toBeGreaterThan(100);
  await draw(page, line(100, 400, 300, 440));
  const second = { x: 90, y: 380, width: 220, height: 80 };
  await expect.poll(() => dark(page, second)).toBeGreaterThan(100);

  // It is in its week, like any other item.
  await page.getByRole('button', { name: 'Back to COMPX101' }).click();
  await expect(page.getByRole('region', { name: /Week 6/ }).or(page.getByRole('main'))).toContainText('Recursion, by hand');
  await page.getByRole('link', { name: /Recursion, by hand/ }).click();
  await expect.poll(() => dark(page, second)).toBeGreaterThan(100);
});

test('a resting palm and a cancelled finger leave no mark, and a cancelled pencil keeps its stroke', async ({ page }) => {
  await firstRun(page, ['COMPX101'], '6');
  await startWriting(page);
  await draw(page, line(100, 200, 110, 202));
  await expect.poll(() => dark(page, wrote)).toBeGreaterThan(0);
  const before = await dark(page, { ...wrote, y: 300, height: 200 });
  await page.evaluate((by) => {
    const el = document.elementFromPoint(200 + by, 400)!;
    const send = (name: string, pointerType: string, id: number, x: number, y: number) =>
      el.dispatchEvent(new PointerEvent(name, { bubbles: true, cancelable: true, pointerId: id, pointerType, clientX: x + by, clientY: y, width: 60, height: 60, pressure: 0.5, buttons: 1, button: 0 }));
    // The palm lands, then the pencil writes, then the palm is taken away by the system.
    send('pointerdown', 'touch', 20, 250, 480);
    send('pointerdown', 'pen', 21, 120, 330);
    for (let i = 1; i < 30; i++) {
      send('pointermove', 'pen', 21, 120 + i * 5, 330 + i);
      if (i % 5 === 0) send('pointermove', 'touch', 20, 250 + i, 480);
    }
    send('pointercancel', 'touch', 20, 250, 480);
    send('pointercancel', 'pen', 21, 265, 360);
  }, across(page));
  await expect.poll(() => dark(page, { ...wrote, y: 300, height: 90 })).toBeGreaterThan(before + 50);
  expect(await dark(page, { x: 230, y: 440, width: 80, height: 80 })).toBe(0);
});

test('keeps the pencil from Scribble on the page, and leaves fingers and typing alone', async ({ page }) => {
  await firstRun(page, ['COMPX101'], '6');
  await startWriting(page);
  await page.getByRole('button', { name: 'Text', exact: true }).click();
  await draw(page, [[120, 260], [120, 260]]);
  await expect(page.locator('[data-surface] textarea')).toBeFocused();
  // Only Safari on an iPad sends these by itself, so this checks our answer to them and not Safari's.
  const stopped = await page.evaluate(() => {
    const canvas = document.querySelector('[data-surface] canvas')!;
    const send = (target: Element, name: string, touchType: string) => {
      const e = Object.assign(new Event(name, { bubbles: true, cancelable: true, composed: true }), { changedTouches: [{ touchType }] });
      target.dispatchEvent(e);
      return e.defaultPrevented;
    };
    return {
      pencil: ['touchstart', 'touchmove'].map((name) => send(canvas, name, 'stylus')),
      finger: ['touchstart', 'touchmove'].map((name) => send(canvas, name, 'direct')),
      typing: ['touchstart', 'touchmove'].map((name) => send(document.querySelector('[data-surface] textarea')!, name, 'stylus')),
      // Double-tap zoom, the magnifier and text selection.
      style: getComputedStyle(canvas.parentElement!).touchAction,
      select: getComputedStyle(canvas.parentElement!).getPropertyValue('-webkit-user-select') || getComputedStyle(canvas.parentElement!).userSelect,
    };
  });
  expect(stopped).toEqual({ pencil: [true, true], finger: [false, false], typing: [false, false], style: 'none', select: 'none' });
});

test('picks up writing, recolours, copies and deletes it with buttons', async ({ page }) => {
  await firstRun(page, ['COMPX101'], '6');
  await startWriting(page);
  await draw(page, line(150, 300, 250, 330));
  await page.getByRole('button', { name: 'Lasso' }).click();
  await draw(page, ring(200, 315, 85));
  const bar = page.getByRole('toolbar', { name: 'Selection' });
  await expect(bar).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(bar).toBeHidden();
  await expect.poll(() => dark(page, { x: 140, y: 290, width: 130, height: 50 })).toBe(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => dark(page, { x: 140, y: 290, width: 130, height: 50 })).toBeGreaterThan(50);
});

test('adds text and pages, shows thumbnails, and exports a PDF', async ({ page }, info) => {
  await firstRun(page, ['COMPX101'], '6');
  await startWriting(page);
  await page.getByRole('button', { name: 'Text', exact: true }).click();
  await draw(page, [[120, 260], [120, 260]]);
  await page.keyboard.type('Base case first');
  await page.keyboard.press('Escape');
  await expect.poll(() => dark(page, { x: 110, y: 250, width: 200, height: 40 })).toBeGreaterThan(20);
  await page.getByRole('button', { name: 'Put on the page' }).click();
  await page.getByRole('menuitem', { name: 'Page after this one' }).click();
  await expect(page.getByText('Page 2 of 2')).toBeVisible();
  if (isPhone(page)) await more(page, 'Pages');
  else await page.getByRole('button', { name: 'Pages', exact: true }).click();
  await expect(page.getByRole('list').getByRole('button', { name: /^Page \d/ })).toHaveCount(2);
  await expectAccessible(page);
  // Turned a quarter, the first page's text runs down the page instead of along it.
  await page.getByRole('button', { name: 'Page 1', exact: true }).click();
  const along = { x: 110, y: 250, width: 200, height: 40 };
  if (!isPhone(page)) {
    await page.getByRole('button', { name: 'Close pages' }).click();
    await expect.poll(() => dark(page, along)).toBeGreaterThan(20);
    await page.getByRole('button', { name: 'Pages', exact: true }).click();
    await page.getByRole('button', { name: /for page 1$/ }).click();
    await page.getByRole('menuitem', { name: 'Turn page' }).click();
    await page.getByRole('button', { name: 'Close pages' }).click();
    await expect.poll(() => dark(page, along)).toBe(0);
  } else await page.getByRole('button', { name: 'Close pages' }).click();

  await more(page, 'Export to PDF');
  await expect(page.getByText(/^Ready: 2 pages/)).toBeVisible();
  test.skip(info.project.name !== 'desktop', 'Phones open the share sheet, which a test cannot see.');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save PDF' }).click()]);
  expect(download.suggestedFilename()).toBe('Recursion, by hand.pdf');
  expect(readFileSync(await download.path()).subarray(0, 5).toString()).toBe('%PDF-');
});

test('a typed note beside the page keeps its own keys', async ({ page }) => {
  await firstRun(page, ['COMPX101'], '6');
  const paper = page.url();
  if (isPhone(page)) {
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByRole('dialog', { name: 'Add' }).getByRole('button', { name: /^Note/ }).click();
  } else await page.getByRole('button', { name: 'New note' }).click();
  await page.getByRole('textbox', { name: 'Title' }).fill('Lecture 6 typed');
  await page.waitForTimeout(1500);
  await page.goto(paper);
  await startWriting(page);
  await draw(page, line(100, 200, 300, 230));
  await more(page, 'Show something beside');
  await page.getByRole('dialog').getByRole('button', { name: /Lecture 6 typed/ }).click();
  const side = page.getByRole('complementary', { name: 'Beside this' });
  const note = side.locator('[contenteditable="true"]').last();
  await note.click();
  await page.keyboard.type('the eraser, the lasso and a tape');
  await expect(note).toContainText('the eraser, the lasso and a tape');
  // None of those letters chose a tool, and undo took back typing and not ink.
  await expect(page.getByRole('button', { name: 'Eraser' })).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.getByRole('button', { name: 'Undo' }).first()).toBeEnabled();
  await expectAccessible(page);
});

test('settings move the toolbar and stay, and presenting shows one page', async ({ page }) => {
  await firstRun(page, ['COMPX101'], '6');
  await startWriting(page);
  await more(page, 'Writing settings');
  await expectAccessible(page);
  await page.getByRole('radio', { name: 'Bottom' }).check();
  await page.getByRole('checkbox', { name: /^Left-handed/ }).check();
  await page.keyboard.press('Escape');
  const bar = page.getByRole('toolbar', { name: 'Writing tools' });
  const height = page.viewportSize()!.height;
  await expect.poll(async () => (await bar.boundingBox())!.y).toBeGreaterThan(height - 120);
  await page.reload();
  await expect.poll(async () => (await bar.boundingBox())!.y).toBeGreaterThan(height - 120);
  await more(page, 'Present');
  await expect(page.getByText('1 of 1')).toBeVisible();
  await expect(bar).toBeHidden();
  await page.getByRole('button', { name: 'Stop presenting' }).click();
  await expect(bar).toBeVisible();
});

for (const scheme of ['light', 'dark'] as const) {
  test(`writing screens pass accessibility checks in ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await firstRun(page, ['COMPX101'], '6');
    await newHandwriting(page);
    await expect(page.getByRole('button', { name: 'Start writing' })).toBeVisible();
    await expectAccessible(page);
    await page.keyboard.press('Escape');
    await startWriting(page);
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Tool options' }).click();
    await expectAccessible(page);
    await page.keyboard.press('Escape');
    await more(page, 'Layers');
    await expectAccessible(page);
    await page.keyboard.press('Escape');
    await more(page, 'Zoom box');
    await expectAccessible(page);
    await expectNoSideScroll(page);
  });
}

test('two devices write on the same page with no connection, and nothing is lost', async ({ page, browser }, info) => {
  await seedDemo(page);
  await page.locator('a[href*="/papers/"]:visible').first().click();
  await startWriting(page);
  await draw(page, line(100, 200, 300, 210));
  await saved(page);
  const carry = (page: Page) => page.evaluate(() => (window as unknown as Uninote).uninoteDev.db.log.since(0));
  const take = (page: Page, changes: unknown[]) => page.evaluate((c) => (window as unknown as Uninote).uninoteDev.db.applyChanges(c).then(() => undefined), changes);

  const other = await (await browser.newContext(info.project.use)).newPage();
  await other.goto(`${DEV}/app/`);
  await expect(other.getByRole('heading', { level: 1 })).toBeVisible();
  await take(other, await carry(page));
  await other.goto(page.url());
  await expect.poll(() => dark(other, wrote)).toBeGreaterThan(100);

  // Each writes something the other cannot see, and the second one also rubs out the first line.
  const [mine, theirs] = [{ x: 90, y: 290, width: 220, height: 40 }, { x: 90, y: 390, width: 220, height: 40 }];
  for (let i = 0; i < 4; i++) await draw(page, line(100 + i * 50, 300, 140 + i * 50, 320));
  for (let i = 0; i < 4; i++) await draw(other, line(100 + i * 50, 400, 140 + i * 50, 420));
  await other.getByRole('button', { name: 'Eraser' }).click();
  await draw(other, line(200, 190, 200, 225));
  await Promise.all([saved(page), saved(other)]);
  expect(await dark(page, theirs)).toBe(0);
  expect(await dark(other, mine)).toBe(0);

  const [a, b] = [await carry(page), await carry(other)];
  await take(page, b);
  await take(other, a);
  for (const p of [page, other]) {
    await expect.poll(() => dark(p, mine)).toBeGreaterThan(100);
    await expect.poll(() => dark(p, theirs)).toBeGreaterThan(100);
    await expect.poll(() => dark(p, { x: 90, y: 190, width: 220, height: 30 })).toBe(0);
  }
  expect(await dark(page, mine)).toBe(await dark(other, mine));
  expect(await dark(page, theirs)).toBe(await dark(other, theirs));
  await other.context().close();
});

test('writes on top of a stand-in document page that keeps its own scrolling', async ({ page }) => {
  await page.goto(`${DEV}/app/`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const src = `/app/@fs/${process.cwd().replaceAll('\\', '/')}/packages/ink/src/index.ts`;
  await page.evaluate(async (src) => {
    const ink = (await import(/* @vite-ignore */ src)) as typeof Ink;
    const viewer = document.createElement('div');
    viewer.id = 'viewer';
    viewer.style.cssText = 'position:fixed;inset:0;overflow:auto;background:#ddd;z-index:99';
    viewer.innerHTML = '<div id="sheet" style="position:relative;width:300px;height:2400px;margin:0 auto;background:#fff"><a id="under" style="position:absolute;top:900px">A link in the document</a><div id="over" style="position:absolute;inset:0"></div></div>';
    document.body.append(viewer);
    const doc = new ink.PageDoc();
    const style = { tool: 'pen', colour: '#0b0b0b', width: 2 } as const;
    const overlay = ink.createOverlay({
      host: viewer.querySelector('#over')!, page: { width: 600, height: 4800 }, doc,
      options: { tool: { kind: 'write', style }, layer: 0, hidden: [false, false], locked: [false, false], hold: true, scratch: true, ahead: false },
      on: { done: () => undefined, select: () => undefined, type: () => undefined, tape: () => undefined, refused: () => undefined },
    });
    Object.assign(window, { stand: { doc, overlay } });
  }, src);
  const left = (page.viewportSize()!.width - 300) / 2;
  const strokes = () => page.evaluate(() => {
    const { doc } = (window as unknown as { stand: { doc: { all(): { points: Float32Array }[] } } }).stand;
    return doc.all().map((e) => [Math.round(e.points[0]!), Math.round(e.points[1]!)]);
  });
  await draw(page, line(left + 50, 100, left + 200, 140), { by: 0 });
  // Kept in the document's own points, which are twice the size of the screen's here.
  const [first] = await strokes();
  expect(Math.abs(first![0]! - 100)).toBeLessThan(4);
  expect(Math.abs(first![1]! - 200)).toBeLessThan(4);
  // A finger still belongs to the viewer.
  await draw(page, line(left + 50, 300, left + 200, 340), { type: 'touch', by: 0 });
  expect(await strokes()).toHaveLength(1);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('#over')!).touchAction)).not.toBe('none');
  // Scrolling moves the writing with the page, and the next stroke lands where it was put.
  await page.evaluate(() => document.querySelector('#viewer')!.scrollTo(0, 500));
  await draw(page, line(left + 50, 100, left + 200, 140), { by: 0 });
  expect(Math.abs((await strokes())[1]![1]! - 1200)).toBeLessThan(6);
  await page.evaluate(() => (window as unknown as { stand: { overlay: { destroy(): void } } }).stand.overlay.destroy());
  expect(await page.locator('#over').evaluate((e) => e.childElementCount)).toBe(0);
});
