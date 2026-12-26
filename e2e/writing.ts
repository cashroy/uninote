import type { Page } from '@playwright/test';
import { expect, newHandwriting } from './helpers';

/** Writing on a page as a pencil would, and looking at what came out. Shared by the ink and sync tests. */

export type Xy = [x: number, y: number];
export const line = (x1: number, y1: number, x2: number, y2: number, n = 12): Xy[] => Array.from({ length: n + 1 }, (_, i) => [x1 + ((x2 - x1) * i) / n, y1 + ((y2 - y1) * i) / n]);
export const ring = (cx: number, cy: number, r: number, n = 24): Xy[] => Array.from({ length: n + 1 }, (_, i) => [cx + r * Math.cos((i / n) * 6.3), cy + r * Math.sin((i / n) * 6.3)]);

export async function startWriting(page: Page, title = 'Recursion, by hand') {
  await newHandwriting(page);
  await page.getByLabel('Title').fill(title);
  await page.getByRole('button', { name: 'Start writing' }).click();
  await expect(page.getByRole('toolbar', { name: 'Writing tools' })).toBeVisible();
  await expect(page.locator('[data-surface] canvas').first()).toBeVisible();
  await expect(page.getByText('Page 1 of 1')).toBeVisible();
}
/** The paper sits in the middle of a wide window, so places in these tests are moved over to it. */
export const across = (page: Page) => (page.viewportSize()!.width > 1200 ? 300 : 0);
/** A pencil, as the browser reports one. Chrome and Safari's engine both take these. */
export async function draw(page: Page, at: Xy[], { type = 'pen', hold = 0, by = across(page) } = {}) {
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
export const dark = (page: Page, box: { x: number; y: number; width: number; height: number }) =>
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
export const saved = (page: Page) => page.waitForTimeout(700);
