import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from './helpers';

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.woff2': 'font/woff2' };
let folder: string;
let server: Server;
let origin: string;

// A copy of the build that can be changed halfway, as a real release would.
test.beforeAll(async () => {
  folder = mkdtempSync(path.join(tmpdir(), 'uninote-update-'));
  cpSync('apps/web/dist', folder, { recursive: true });
  server = createServer((request, response) => {
    const name = new URL(request.url!, 'http://x').pathname.replace(/^\/app\//, '');
    const file = path.extname(name) ? name : 'index.html';
    try {
      const body = readFileSync(path.join(folder, file));
      response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'text/plain', 'cache-control': 'no-cache' }).end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((ready) => server.listen(0, 'localhost', ready));
  origin = `http://localhost:${(server.address() as AddressInfo).port}`;
});
test.afterAll(() => {
  server.close();
  rmSync(folder, { recursive: true, force: true });
});

test('says when a new version is ready, and switches only when asked', async ({ page }) => {
  await page.goto(`${origin}/app/`);
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  const prompt = page.getByText('A new version of UniNote is ready.');
  await expect(prompt).toBeHidden();

  const before = readFileSync(path.join(folder, 'index.html'), 'utf8');
  writeFileSync(path.join(folder, 'index.html'), before.replace('<html lang="en">', '<html lang="en" data-release="next">'));
  const sw = readFileSync(path.join(folder, 'sw.js'), 'utf8');
  const changed = sw.replace(/(url:\s*"index\.html",\s*revision:\s*")[^"]+|(revision:\s*")[^"]+(",\s*url:\s*"index\.html")/, (_m, a, b, c) => (a ? `${a}next` : `${b}next${c}`));
  expect(changed).not.toBe(sw);
  writeFileSync(path.join(folder, 'sw.js'), changed);

  await page.reload();
  await expect(prompt).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('html')).not.toHaveAttribute('data-release', 'next');
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-release', 'next');
  await expect(prompt).toBeHidden();
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
});
