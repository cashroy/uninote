import type { DesktopCommand } from '@uninote/core';
import { app, type BrowserWindow, clipboard, Menu, type MenuItemConstructorOptions, shell } from 'electron';

type Send = (command: DesktopCommand) => void;

/**
 * On a Mac this is the menu along the top. On Windows the header takes the place of the title bar, so nothing shows and
 * this is only where the shortcuts come from. So everything here must also be somewhere in the app itself.
 */
export function buildMenu(send: Send, addFiles: () => void): Menu {
  const mac = process.platform === 'darwin';
  const item = (label: string, command: DesktopCommand, accelerator?: string): MenuItemConstructorOptions => ({ label, click: () => send(command), ...(accelerator ? { accelerator } : {}) });
  const line: MenuItemConstructorOptions = { type: 'separator' };
  const settings = item('Settings', 'settings', 'CmdOrCtrl+,');
  return Menu.buildFromTemplate([
    ...(mac
      ? [{ label: app.name, submenu: [item('About UniNote', 'about'), item('Check for updates', 'updates'), line, settings, line, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, line, { role: 'quit' }] } satisfies MenuItemConstructorOptions]
      : []),
    {
      label: 'File',
      submenu: [
        item('New note', 'new-note', 'CmdOrCtrl+N'), { label: 'Add files', accelerator: 'CmdOrCtrl+O', click: addFiles }, line,
        item('Bring in version 1', 'import'), item('Connect Moodle (Beta)', 'moodle'),
        ...(mac ? [line, { role: 'close' as const }] : [line, settings, line, { role: 'quit' as const }]),
      ],
    },
    { role: 'editMenu' },
    {
      label: 'Go',
      submenu: [item('Search or ask', 'search', 'CmdOrCtrl+K'), line, item('Today', 'today', 'CmdOrCtrl+1'), item('Plan', 'plan', 'CmdOrCtrl+2'), item('Study', 'study', 'CmdOrCtrl+3'), item('Files', 'papers', 'CmdOrCtrl+4')],
    },
    {
      label: 'View',
      submenu: [
        { role: 'resetZoom' }, { role: 'zoomIn' },
        // Ctrl and = is the same key as + without Shift, and is what most people press.
        { role: 'zoomIn', accelerator: 'CmdOrCtrl+=', visible: false, acceleratorWorksWhenHidden: true },
        { role: 'zoomOut' }, line, { role: 'togglefullscreen' },
        ...(app.isPackaged ? [] : [{ role: 'reload' as const }, { role: 'toggleDevTools' as const }]),
      ],
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        { label: 'UniNote website', click: () => void shell.openExternal('https://uninote.cashroy.uk') },
        ...(mac ? [] : [line, item('Check for updates', 'updates'), item('About UniNote', 'about')]),
      ],
    },
  ]);
}

/** The right-click menu: spelling, then cut, copy and paste. Nothing shows where none of them would work. */
export function addContextMenu(win: BrowserWindow) {
  const { webContents } = win;
  webContents.on('context-menu', (_event, { isEditable, misspelledWord, dictionarySuggestions, selectionText, linkURL, editFlags }) => {
    const items: MenuItemConstructorOptions[] = [];
    if (isEditable && misspelledWord) {
      items.push(...dictionarySuggestions.slice(0, 5).map((word) => ({ label: word, click: () => webContents.replaceMisspelling(word) })));
      if (!dictionarySuggestions.length) items.push({ label: 'No suggestions', enabled: false });
      items.push({ label: 'Add to dictionary', click: () => void webContents.session.addWordToSpellCheckerDictionary(misspelledWord) }, { type: 'separator' });
    }
    if (/^https?:/i.test(linkURL)) items.push({ label: 'Copy link', click: () => clipboard.writeText(linkURL) });
    if (isEditable) items.push({ role: 'cut', enabled: editFlags.canCut }, { role: 'copy', enabled: editFlags.canCopy }, { role: 'paste', enabled: editFlags.canPaste }, { type: 'separator' }, { role: 'selectAll' });
    else if (selectionText.trim()) items.push({ role: 'copy' });
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });
}
