import type { DesktopUpdate } from '@uninote/core';
import { app, shell } from 'electron';
import { autoUpdater } from 'electron-updater';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { answer, type Page, tell } from './ipc';

/**
 * Finds and fetches new versions in the background. It never interrupts: a new version goes in when the student
 * closes the app, or when they press Restart. Where the app cannot replace itself, it says so and opens the website.
 */
const HOUR = 3_600_000;
const DOWNLOADS = 'https://uninote.cashroy.uk/#download';

export function registerUpdates(page: Page, isBusy: () => boolean) {
  // A development build may be pointed at a pretend server. It then only looks, and never installs.
  const trial = app.isPackaged ? undefined : process.env.UNINOTE_UPDATE_URL;
  const on = app.isPackaged || !!trial;
  // Unsigned Mac apps cannot be replaced by an updater, and neither can a copy that was not installed.
  const byHand = process.platform !== 'win32' || !!process.env.PORTABLE_EXECUTABLE_FILE || process.env.UNINOTE_UPDATE_BY_HAND === '1';
  let now: DesktopUpdate = { state: on ? 'idle' : 'off' };
  let looking: Promise<DesktopUpdate> | null = null;
  const set = (next: DesktopUpdate) => {
    now = next;
    tell(page, { type: 'update', update: next });
  };

  if (on) {
    // Its own log would hold paths with the student's name in them.
    autoUpdater.logger = null;
    autoUpdater.autoDownload = !byHand;
    autoUpdater.autoInstallOnAppQuit = !byHand && !trial;
    autoUpdater.allowDowngrade = false;
    autoUpdater.disableWebInstaller = true;
    if (trial) {
      // An installed copy has this file from the installer.
      const config = path.join(app.getPath('userData'), 'trial-update.yml');
      mkdirSync(path.dirname(config), { recursive: true });
      writeFileSync(config, `provider: generic\nurl: ${JSON.stringify(trial)}\nupdaterCacheDirName: uninote-trial-updater\n`);
      autoUpdater.updateConfigPath = config;
      autoUpdater.forceDevUpdateConfig = true;
    }
    autoUpdater.on('update-available', ({ version }) => set({ state: byHand ? 'by-hand' : 'downloading', version }));
    autoUpdater.on('update-not-available', () => set({ state: 'current' }));
    autoUpdater.on('update-downloaded', ({ version }) => set({ state: 'ready', version }));
    // Having no connection is ordinary. It only matters to someone who asked.
    autoUpdater.on('error', () => now.state !== 'ready' && set({ state: 'failed' }));
  }

  const check = () => {
    if (!on || now.state === 'ready' || now.state === 'downloading') return Promise.resolve(now);
    looking ??= (async () => {
      set({ state: 'checking' });
      const found = await autoUpdater.checkForUpdates().catch(() => null);
      // The `error` event above says when this goes wrong.
      found?.downloadPromise?.catch(() => undefined);
      if (now.state === 'checking') set({ state: 'failed' });
      return now;
    })().finally(() => (looking = null));
    return looking;
  };
  if (on) {
    setTimeout(() => void check(), trial ? 0 : 30_000).unref();
    setInterval(() => void check(), 4 * HOUR).unref();
  }

  answer(page, 'updates:now', () => now);
  answer(page, 'updates:check', check);
  answer(page, 'updates:restart', () => {
    if (now.state !== 'ready' || isBusy() || trial) return;
    // After this answer has gone back. Closing the windows first lets notes finish saving.
    setImmediate(() => autoUpdater.quitAndInstall(true, true));
  });
  answer(page, 'updates:open-downloads', () => shell.openExternal(DOWNLOADS));
}
