import { app, BrowserWindow, ipcMain, Menu, nativeTheme, protocol, session, shell } from 'electron';
import path from 'node:path';
import { registerGoogle } from './google';
import { ORIGIN, SCHEME, START } from './scheme';
import { serve } from './serve';

/**
 * Version 1 keeps the student's library in the folder called "UniNote". Until milestone 9 builds the
 * import, version 2 must never open that folder, so it always sets its own, even when packaged.
 */
app.setPath('userData', process.env.UNINOTE_USER_DATA ?? path.join(app.getPath('appData'), 'UniNote 2 Dev'));
app.setName('UniNote');
// The real id belongs to installed copies. A development run must not group with the owner's v1 on the taskbar.
app.setAppUserModelId(app.isPackaged ? 'com.choco.uninote' : 'com.choco.uninote.dev');

const DEV_URL = app.isPackaged ? undefined : process.env.UNINOTE_DEV_URL;
const HOME = DEV_URL ?? START;
const TRUSTED = DEV_URL ? new URL(DEV_URL).origin : ORIGIN;
const WEB_ROOT = app.isPackaged ? path.join(process.resourcesPath, 'web') : path.resolve(__dirname, '../../web/dist');
const HEADER = 56;

protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } },
]);

/** `URL.origin` is "null" for custom schemes in Node, so compare the parts. */
const isOurs = (address: string) => {
  try {
    const url = new URL(address);
    return `${url.protocol}//${url.host}` === TRUSTED;
  } catch {
    return false;
  }
};

let win: BrowserWindow | null = null;

function createWindow() {
  const dark = nativeTheme.shouldUseDarkColors;
  const background = dark ? '#0b0b0b' : '#ffffff';
  win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 400,
    minHeight: 560,
    show: false,
    title: 'UniNote',
    icon: path.join(__dirname, '../assets/icon.png'),
    backgroundColor: background,
    ...(process.platform === 'darwin'
      ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 20, y: HEADER / 2 - 7 } }
      : { titleBarStyle: 'hidden' as const, titleBarOverlay: { color: background, symbolColor: dark ? '#f5f5f7' : '#0b0b0b', height: HEADER - 1 } }),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      additionalArguments: [`--uninote-version=${app.getVersion()}`],
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: true,
    },
  });
  win.once('ready-to-show', () => win?.show());
  win.on('closed', () => (win = null));
  void win.loadURL(HOME);
}

// The app never leaves its own origin. Ordinary web links open in the student's browser.
app.on('web-contents-created', (_event, contents) => {
  const openOutside = (address: string) => {
    if (/^(https?|mailto):/i.test(address)) void shell.openExternal(address);
  };
  contents.setWindowOpenHandler(({ url }) => {
    openOutside(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (event) => {
    if (isOurs(event.url)) return;
    event.preventDefault();
    openOutside(event.url);
  });
  contents.on('will-attach-webview', (event) => event.preventDefault());
});

const COLOUR = /^#[0-9a-f]{6}$/i;
ipcMain.on('title-bar', (event, colours: unknown) => {
  if (!win || event.sender !== win.webContents || !event.senderFrame || !isOurs(event.senderFrame.url)) return;
  const { background, symbols } = (colours ?? {}) as Record<string, unknown>;
  if (typeof background !== 'string' || typeof symbols !== 'string' || !COLOUR.test(background) || !COLOUR.test(symbols)) return;
  win.setBackgroundColor(background);
  if (process.platform !== 'darwin') win.setTitleBarOverlay({ color: background, symbolColor: symbols, height: HEADER - 1 });
});

registerGoogle(
  (event) => !!win && event.sender === win.webContents && !!event.senderFrame && isOurs(event.senderFrame.url),
  () => {
    if (win?.isMinimized()) win.restore();
    win?.focus();
  },
);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
  app.on('activate', () => {
    if (!win) createWindow();
  });
  void app.whenReady().then(() => {
    protocol.handle(SCHEME, (request) => serve(WEB_ROOT, request));
    // Only what the app uses, and only for the app itself.
    const allowed = new Set(['media', 'clipboard-sanitized-write', 'persistent-storage', 'notifications', 'fullscreen']);
    session.defaultSession.setPermissionRequestHandler((_contents, permission, done, details) => done(allowed.has(permission) && isOurs(details.requestingUrl)));
    session.defaultSession.setPermissionCheckHandler((_contents, permission, origin) => allowed.has(permission) && isOurs(origin));
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        ...(process.platform === 'darwin' ? [{ role: 'appMenu' as const }] : []),
        { role: 'editMenu' },
        {
          label: 'View',
          submenu: [
            { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' },
            ...(app.isPackaged ? [] : [{ role: 'reload' as const }, { role: 'toggleDevTools' as const }]),
          ],
        },
        { role: 'windowMenu' },
      ]),
    );
    createWindow();
  });
}
