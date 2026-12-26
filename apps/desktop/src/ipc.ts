import type { DesktopEvent } from '@uninote/core';
import { type BrowserWindow, ipcMain, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';

export interface Page {
  /** The one window that may ask for anything. */
  window(): BrowserWindow | null;
  isOurs(address: string): boolean;
}

/** Only our own page, in the top frame of our own window, gets an answer. */
export const fromPage = (page: Page, event: IpcMainEvent | IpcMainInvokeEvent): boolean => {
  const win = page.window();
  return !!win && event.sender === win.webContents && !!event.senderFrame && event.senderFrame === win.webContents.mainFrame && page.isOurs(event.senderFrame.url);
};

/** Answers one named question. Whoever writes `run` still checks each value: they arrive as `unknown`. */
export function answer(page: Page, name: string, run: (...values: unknown[]) => unknown) {
  ipcMain.handle(name, async (event, ...values: unknown[]) => {
    if (!fromPage(page, event)) throw new Error('Not allowed');
    return run(...values);
  });
}

export const tell = (page: Page, event: DesktopEvent) => {
  const win = page.window();
  if (win && !win.isDestroyed() && page.isOurs(win.webContents.getURL())) win.webContents.send('event', event);
};
