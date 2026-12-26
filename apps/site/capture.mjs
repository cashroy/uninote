// Takes the pictures of the app:  npm run captures -w @uninote/site  (add names to take only those)
// Starts the app on port 5184 (or UNINOTE_SITE_PORT) and fills it with the invented demo data from packages/core/src/demo.ts.
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { CAPTURES, DEVICES } from './captures.mjs';

const PORT = Number(process.env.UNINOTE_SITE_PORT ?? 5184);
const only = process.argv.slice(2);
const wanted = Object.entries(CAPTURES).filter(([id, c]) => c.ready && (!only.length || only.includes(id)));
const url = `http://localhost:${PORT}/app/`;
const web = fileURLToPath(new URL('../web', import.meta.url));
const vite = fileURLToPath(new URL('../../node_modules/vite/bin/vite.js', import.meta.url));
const server = spawn(process.execPath, [vite, '--port', String(PORT), '--strictPort'], { cwd: web, stdio: ['ignore', 'ignore', 'inherit'] });

try {
  for (let i = 0; ; i++) {
    if (server.exitCode !== null) throw new Error('The app did not start. The reason is above: often another copy of it is running from this folder.');
    if (await fetch(url).then((r) => r.ok, () => false)) break;
    if (i > 100) throw new Error('The app did not start.');
    await new Promise((r) => setTimeout(r, 200));
  }
  const browser = await chromium.launch();
  try {
    // One at a time: the first visit makes the development server prepare the app.
    for (const [id, capture] of wanted) {
      const { width, height, scale, widths } = DEVICES[capture.device];
      const phone = capture.device === 'phone';
      const context = await browser.newContext({
        viewport: { width, height }, deviceScaleFactor: scale, isMobile: phone, hasTouch: phone,
        colorScheme: capture.theme, locale: 'en-GB', timezoneId: 'UTC', reducedMotion: 'reduce',
      });
      const page = await context.newPage();
      // The same day every time, so pictures only change when the app does.
      await page.clock.setFixedTime(new Date('2027-04-07T10:00:00Z'));
      await page.goto(url);
      await page.getByRole('heading', { level: 1 }).waitFor();
      await page.waitForFunction(() => 'uninoteDev' in window);
      await page.evaluate(() => void window.uninoteDev.seed());
      await page.getByRole('heading', { level: 1, name: 'Today' }).waitFor();
      await capture.open(page);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(400);
      const text = await page.locator('body').innerText();
      if (/not built/i.test(text)) throw new Error(`"${id}" shows something that is not built yet. It cannot go on the site.`);
      const png = await page.screenshot({ animations: 'disabled' });
      for (const w of widths) {
        rmSync(new URL(`./src/captures/${id}-${w}.webp`, import.meta.url), { force: true });
        await sharp(png).resize(w).webp({ quality: 86, effort: 6 }).toFile(fileURLToPath(new URL(`./src/captures/${id}-${w}.webp`, import.meta.url)));
      }
      await context.close();
      console.log(`Captured ${id}`);
    }
  } finally {
    await browser.close();
  }
} finally {
  server.kill();
}
