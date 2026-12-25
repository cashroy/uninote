import type { DesktopFile, MoodleResult } from '@uninote/core';
import { app, BrowserWindow, session, type Session } from 'electron';
import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { answer, type Page, tell } from './ipc';
import { MAX_FILE, MoodleError, MoodleReader, readAddress, readSite } from './moodle-read';
import type { Shelf } from './shelf';

/**
 * Connect Moodle. The student signs in themselves, in a window of its own that the app cannot reach into: it has no
 * bridge, no permissions, and storage in memory that is gone afterwards. UniNote never sees the password. Afterwards
 * the main process asks that Moodle for the list of courses, and only the files the student picks.
 */

/** Runs apart from the page's own code. It only reads what Moodle writes at the top of each of its pages. */
const LOOK = `(() => {
  const script = [...document.scripts].map((s) => s.textContent || '').find((t) => t.includes('M.cfg') && t.includes('sesskey'));
  return { config: script ? script.slice(0, 20000) : '', classes: document.body ? document.body.className.slice(0, 2000) : '' };
})()`;

export function registerMoodle(page: Page, shelf: Shelf) {
  const trusted = app.isPackaged ? undefined : process.env.UNINOTE_FAKE_MOODLE_URL;
  let win: BrowserWindow | null = null;
  let own: Session | null = null;
  let reader: MoodleReader | null = null;
  let folder: string | null = null;
  let held: string[] = [];
  let count = 0;

  const allowed = (address: string) => /^https:\/\//i.test(address) || (!!trusted && address.startsWith(`${trusted}/`));

  async function forget() {
    const [window, used, files] = [win, own, folder];
    win = own = reader = folder = null;
    shelf.forget(held);
    held = [];
    if (window && !window.isDestroyed()) window.destroy();
    await used?.closeAllConnections();
    await used?.clearStorageData();
    if (files) await rm(files, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  }

  async function open(address: unknown): Promise<MoodleResult<{ site: string }>> {
    const url = readAddress(address, trusted);
    if (!url) return { ok: false, problem: 'bad-address' };
    await forget();
    // Without "persist:" it is only ever in memory. A new one each time, so nothing is left from the last.
    const used = (own = session.fromPartition(`moodle-${++count}`, { cache: false }));
    used.setPermissionRequestHandler((_contents, _permission, done) => done(false));
    used.setPermissionCheckHandler(() => false);
    used.on('will-download', (event) => event.preventDefault());
    const window = (win = new BrowserWindow({
      width: 980, height: 760, minWidth: 400, minHeight: 500, title: url.hostname, autoHideMenuBar: true,
      ...(page.window() ? { parent: page.window()! } : {}),
      webPreferences: { session: used, contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false, devTools: !app.isPackaged },
    }));
    window.removeMenu();
    const { webContents } = window;
    // The title always says whose page this is, whatever the page would like it to say.
    webContents.on('page-title-updated', (event) => event.preventDefault());
    const name = () => {
      const at = URL.parse(webContents.getURL());
      if (at?.host) window.setTitle(`${at.host} - sign in to your Moodle`);
    };
    webContents.on('did-navigate', name);
    webContents.on('will-navigate', (event) => !allowed(event.url) && event.preventDefault());
    webContents.on('will-redirect', (event) => event.isMainFrame && !allowed(event.url) && event.preventDefault());
    webContents.on('will-attach-webview', (event) => event.preventDefault());
    webContents.setWindowOpenHandler(({ url: next }) => {
      // Some sign-ins open another window. One is enough.
      if (allowed(next)) void webContents.loadURL(next).catch(() => undefined);
      return { action: 'deny' };
    });
    webContents.on('did-finish-load', () => void (async () => {
      const at = webContents.getURL();
      if (reader || own !== used || URL.parse(at)?.origin !== url.origin) return;
      const found = await webContents.executeJavaScriptInIsolatedWorld(990, [{ code: LOOK }]).catch(() => null);
      const site = readSite(found, at);
      if (!site || reader || own !== used) return;
      reader = new MoodleReader(site, (to, init) => used.fetch(to, { ...init, credentials: 'include', cache: 'no-store' }));
      window.hide();
      page.window()?.focus();
      tell(page, { type: 'moodle', state: 'signed-in' });
    })());
    window.on('closed', () => {
      if (win !== window) return;
      win = null;
      // Closed before signing in. After that the window is only hidden.
      void forget().then(() => tell(page, { type: 'moodle', state: 'closed' }));
    });
    try {
      await webContents.loadURL(url.href);
    } catch (error) {
      // Being sent on somewhere else during sign-in also ends up here, and is fine.
      if (!/ERR_ABORTED/.test(String(error)) && win === window) {
        await forget();
        return { ok: false, problem: 'offline' };
      }
    }
    return { ok: true, value: { site: url.hostname } };
  }

  async function using<T>(run: (reader: MoodleReader) => Promise<T>): Promise<MoodleResult<T>> {
    if (!reader) return { ok: false, problem: 'closed' };
    try {
      return { ok: true, value: await run(reader) };
    } catch (error) {
      return { ok: false, problem: error instanceof MoodleError ? error.problem : 'failed' };
    }
  }

  async function fetchFile(using: MoodleReader, id: string): Promise<DesktopFile> {
    const { name, body } = await using.file(id);
    const here = (folder ??= await mkdtemp(path.join(tmpdir(), 'uninote-moodle-')));
    // Numbered, because two files may share a name.
    const to = path.join(here, `${++count}`);
    let size = 0;
    const measure = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        size += chunk.length;
        done(size > MAX_FILE ? new MoodleError('too-large') : null, chunk);
      },
    });
    try {
      await pipeline(Readable.fromWeb(body as Parameters<typeof Readable.fromWeb>[0]), measure, createWriteStream(to, { flags: 'wx' }));
    } catch (error) {
      await rm(to, { force: true });
      throw error instanceof MoodleError ? error : new MoodleError('offline');
    }
    const file = await shelf.put(to, name);
    if (!file) throw new MoodleError('failed');
    held.push(file.ref);
    return file;
  }

  answer(page, 'moodle:open', open);
  answer(page, 'moodle:courses', () => using((r) => r.courses()));
  answer(page, 'moodle:files', (id) => using((r) => r.files(String(id))));
  answer(page, 'moodle:fetch', (id) => using((r) => fetchFile(r, String(id))));
  answer(page, 'moodle:close', forget);
  return { forget };
}
