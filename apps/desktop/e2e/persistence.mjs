// Proves that the desktop app keeps its data: starts the real app, saves a paper and a file, closes it,
// starts it again and looks. Then does it again with OPFS switched off, to prove the fallback.
// Uses a temporary folder, never the student's own.
import { _electron as electron } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Resolved, because a trailing backslash breaks argument quoting on Windows.
const app = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });

async function open(userData) {
  const { ELECTRON_RUN_AS_NODE: _, UNINOTE_DEV_URL: __, UNINOTE_V1_FOLDER: ___, ...env } = process.env;
  const running = await electron.launch({ args: [app], timeout: 20_000, env: { ...env, UNINOTE_USER_DATA: userData } });
  const page = await running.firstWindow();
  page.setDefaultTimeout(15_000);
  page.on('pageerror', (e) => console.error('page error:', e.message));
  page.on('console', (m) => m.type() === 'error' && console.error('console:', m.text()));
  await page.waitForSelector('h1');
  return { running, page };
}

const storage = (page) =>
  page.evaluate(async () => {
    const db = await new Promise((ok, no) => {
      const r = indexedDB.open('uninote');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
    const count = (store) => new Promise((ok) => (db.transaction(store).objectStore(store).count().onsuccess = (e) => ok(e.target.result)));
    const counts = { papers: await count('papers'), changes: await count('_changes') };
    db.close();
    return counts;
  });

const folder = mkdtempSync(path.join(tmpdir(), 'uninote-e2e-'));
let running;
let page;
try {
  ({ running, page } = await open(folder));
  assert.equal(await running.evaluate(({ app }) => app.getPath('userData')), folder);
  assert.equal(await page.evaluate(() => location.origin), 'app://uninote');
  assert.equal(await page.evaluate(() => isSecureContext && !('require' in window) && !('process' in window)), true);
  assert.deepEqual(await page.evaluate(() => Object.keys(window.uninote).sort()), ['ai', 'calendar', 'files', 'google', 'moodle', 'on', 'platform', 'setBusy', 'setTitleBar', 'share', 'updates', 'v1', 'version']);
  if (shots) await page.screenshot({ path: path.join(shots, 'desktop-welcome.png') });

  await page.getByRole('textbox', { name: /1$/ }).fill('COMPX101');
  await page.getByRole('button', { name: /^Start with/ }).click();
  await page.getByRole('heading', { name: 'COMPX101' }).waitFor();
  const before = await storage(page);
  assert.equal(before.papers, 1);
  const opfs = await page.evaluate(async () => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('files', { create: true });
    const writer = await (await dir.getFileHandle('restart-test', { create: true })).createWritable();
    await writer.write(new Uint8Array(2_000_000).fill(7));
    await writer.close();
    return 'written';
  }).catch((e) => `failed: ${e.message}`);
  console.log('OPFS on app://uninote:', opfs);
  if (shots) await page.screenshot({ path: path.join(shots, 'desktop-paper.png') });
  await running.close();

  ({ running, page } = await open(folder));
  await page.getByRole('link', { name: 'COMPX101' }).first().waitFor();
  assert.deepEqual(await storage(page), before);
  console.log('IndexedDB after restart: kept');
  if (opfs === 'written') {
    const kept = await page.evaluate(async () => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('files');
      const bytes = new Uint8Array(await (await (await dir.getFileHandle('restart-test')).getFile()).arrayBuffer());
      return bytes.length === 2_000_000 && bytes.every((b) => b === 7);
    });
    assert.equal(kept, true);
    console.log('OPFS after restart: kept');
  }
  // An outside link must not take over the window, and an address inside the app must open after a reload.
  await page.evaluate(() => location.assign('https://example.invalid/'));
  await page.waitForTimeout(300);
  assert.match(page.url(), /^app:\/\/uninote\/app\//);
  await page.goto('app://uninote/app/settings');
  const kind = page.getByText(opfs === 'written' ? 'Private file storage' : 'The app database');
  await kind.waitFor();

  // The fallback: with OPFS broken, the app must notice and use IndexedDB.
  await page.addInitScript(() => {
    FileSystemFileHandle.prototype.createWritable = () => Promise.reject(new Error('switched off'));
  });
  await page.reload();
  await page.getByText('The app database').waitFor();
  console.log('Fallback without OPFS: works');
  await running.close();
  console.log('Desktop persistence: pass');
} finally {
  // Closed first: an open app locks the folder, and that error would hide the one that matters.
  await running?.close().catch(() => {});
  rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
}
