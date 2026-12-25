// Opens every page of dist/ in a browser and looks for problems:  npm run check:pages -w @uninote/site
// Layout from 320 to 1920 px, accessibility, broken links, console errors, the gliding logo and its fallbacks.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { chromium } from '@playwright/test';

const SITE = `http://localhost:${process.env.UNINOTE_SITE_PORT ?? 5184}`;
const PAGES = ['/', '/privacy/', '/terms/', '/nowhere/'];
const problems = [];
const expect = (ok, what) => { if (!ok) problems.push(what); };

const server = (await fetch(SITE).catch(() => null)) ? null : spawn(process.execPath, [fileURLToPath(new URL('./serve.mjs', import.meta.url))]);
for (let i = 0; i < 50 && !(await fetch(SITE).catch(() => null)); i++) await new Promise((r) => setTimeout(r, 100));
const browser = await chromium.launch();

const open = async (path, options = {}) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options });
  const page = await context.newPage();
  page.on('console', (m) => m.type() === 'error' && !(path === '/nowhere/' && /404/.test(m.text())) && problems.push(`${path}: ${m.text()}`));
  page.on('pageerror', (e) => problems.push(`${path}: ${e.message}`));
  await page.goto(SITE + path);
  await page.evaluate(() => document.fonts.ready);
  return page;
};
const wordmark = (page, y) => page.evaluate(async (top) => {
  scrollTo({ top, behavior: 'instant' });
  await new Promise((r) => setTimeout(r, 100));
  const look = (s) => {
    const e = document.querySelector(s);
    const b = e.getBoundingClientRect();
    return { x: b.x, y: b.y, width: b.width, seen: getComputedStyle(e).visibility === 'visible' };
  };
  return { mega: look('.mega'), brand: look('.brand .wordmark') };
}, y);

const jobs = [
  ...PAGES.map(async (path) => {
    const page = await open(path, { reducedMotion: 'reduce' });
    await page.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = true)));
    for (const width of [320, 360, 390, 430, 540, 619, 620, 760, 860, 1024, 1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 800 });
      const wide = await page.evaluate(() => {
        const w = document.documentElement.clientWidth;
        return [...document.querySelectorAll('body *')].filter((e) => !e.closest('svg') && e.getBoundingClientRect().right > w + 1).map((e) => e.className || e.tagName);
      });
      expect(!wide.length, `${path} at ${width}: past the edge: ${wide.slice(0, 4)}`);
    }
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      for (const v of violations) problems.push(`${path} at ${width}: ${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`);
    }
    const links = await page.evaluate(() => [...document.querySelectorAll('a[href], img')].map((e) => e.getAttribute('href') ?? e.currentSrc ?? e.src));
    for (const link of new Set(links)) {
      const url = new URL(link, SITE + path);
      if (url.origin !== SITE || url.pathname.startsWith('/app/')) continue;
      const res = await fetch(url);
      const html = url.hash ? await res.text() : '';
      expect(res.ok || url.pathname === '/nowhere/', `${path}: broken link ${link}`);
      expect(!url.hash || url.pathname === '/nowhere/' || html.includes(`id="${url.hash.slice(1)}"`), `${path}: nothing called ${link}`);
    }
  }),
  ...[[1440, 900], [390, 844], [320, 568], [844, 390]].map(async ([width, height]) => {
    const page = await open('/', { viewport: { width, height } });
    const top = await wordmark(page, 0);
    const gap = await page.evaluate(() => document.querySelector('.hero .wrap').getBoundingClientRect().top - document.querySelector('.mega').getBoundingClientRect().bottom);
    expect(top.mega.seen && !top.brand.seen, `glide ${width}: the big logo should show first`);
    expect(gap > 8, `glide ${width}x${height}: the logo is ${gap}px from the words below it`);
    const near = await wordmark(page, height * 0.549);
    expect(Math.abs(near.mega.x - near.brand.x) < 1 && Math.abs(near.mega.y - near.brand.y) < 1 && Math.abs(near.mega.width - near.brand.width) < 1, `glide ${width}: does not land on the header logo`);
    const end = await wordmark(page, height);
    expect(!end.mega.seen && end.brand.seen, `glide ${width}: the header logo should take over`);
  }),
  (async () => {
    const page = await open('/', { reducedMotion: 'reduce' });
    const [a, b, c] = [await wordmark(page, 0), await wordmark(page, 200), await wordmark(page, 900)];
    expect(a.mega.width === b.mega.width && Math.abs(a.mega.y - b.mega.y - 200) < 1, 'reduced motion: the logo should only scroll');
    expect(!a.brand.seen && c.brand.seen, 'reduced motion: the header logo should appear once the big one has gone');
  })(),
  (async () => {
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto(SITE);
    expect(await page.locator('.brand').isVisible() && await page.locator('.mega').isVisible(), 'no JavaScript: both logos should show');
    await page.locator('summary').first().click();
    expect(await page.locator('.answer').first().isVisible(), 'no JavaScript: questions should open');
  })(),
  (async () => {
    const page = await open('/#warnings');
    expect(await page.locator('#warnings .answer').isVisible(), 'the link to the warnings should open them');
    const phone = await open('/', { viewport: { width: 390, height: 844 }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)' });
    expect((await phone.locator('[data-get]').getAttribute('href')) === '#iphone', 'an iPhone should be sent to the guide');
  })(),
];
await Promise.all(jobs.map((j) => j.catch((e) => problems.push(e.message))));
await browser.close();
server?.kill();
console.log(problems.length ? `FAIL\n${problems.join('\n')}` : 'Every page passed.');
process.exit(problems.length ? 1 : 0);
