import type { DesktopCommand } from '@uninote/core';
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, protocol, screen, session, shell, systemPreferences } from 'electron';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { registerAi } from './ai';
import { fetchCalendar } from './calendar';
import { get } from './get';
import { registerGoogle } from './google';
import { answer, fromPage, type Page, tell } from './ipc';
import { addContextMenu, buildMenu } from './menu';
import { registerMoodle } from './moodle';
import { ORIGIN, SCHEME, START } from './scheme';
import { serve } from './serve';
import { registerShare } from './share';
import { filesIn, Shelf } from './shelf';
import { registerUpdates } from './updates';
import { registerV1, v1Folder } from './v1';
import { placeWindow, readState, saveState, SMALLEST } from './window-state';

/** Set by build.mjs for a copy that is only for trying the installer. It keeps well away from the real one. */
const TRIAL = process.env.UNINOTE_TRIAL === '1';
/**
 * Version 1 keeps the student's library in the folder called "UniNote", so version 2 has one of its own, for good.
 * A development run has another, so that it cannot touch the library of the installed app. Never change these: the
 * library is inside.
 */
const FOLDER = TRIAL ? 'UniNote Trial' : app.isPackaged ? 'UniNote 2' : 'UniNote 2 Dev';
app.setPath('userData', process.env.UNINOTE_USER_DATA ?? path.join(app.getPath('appData'), FOLDER));
app.setName('UniNote');
// The real id belongs to installed copies. A development run must not group with the installed one on the taskbar.
app.setAppUserModelId(TRIAL ? 'com.choco.uninote.trial' : app.isPackaged ? 'com.choco.uninote' : 'com.choco.uninote.dev');
/** Only an installed copy looks for a real version 1 library. Others have to be told where a made-up one is. */
const V1 = process.env.UNINOTE_V1_FOLDER ?? (app.isPackaged && !TRIAL ? v1Folder() : null);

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
let busy: 'recording' | 'importing' | null = null;
let quitting = false;
const page: Page = { window: () => win, isOurs };
const shelf = new Shelf();

const show = () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
};

function createWindow() {
  const dark = nativeTheme.shouldUseDarkColors;
  const background = dark ? '#0b0b0b' : '#ffffff';
  const stateFile = path.join(app.getPath('userData'), 'window.json');
  const { maximized, ...box } = placeWindow(readState(stateFile), [screen.getPrimaryDisplay(), ...screen.getAllDisplays()].map((d) => d.workArea));
  const made = (win = new BrowserWindow({
    ...box,
    minWidth: SMALLEST.width,
    minHeight: SMALLEST.height,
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
      // A lecture must keep recording at full speed while the window is behind another one.
      backgroundThrottling: false,
    },
  }));
  made.once('ready-to-show', () => made.show());
  addContextMenu(made);

  // With a screen set to 150%, a window comes out a few pixels larger than asked. Saving that would make it grow a
  // little on every start, so one that nobody moved is saved as it was asked for.
  const came = made.getNormalBounds();
  const same = (now: Electron.Rectangle) => (['x', 'y', 'width', 'height'] as const).every((k) => now[k] === came[k]);
  let later: NodeJS.Timeout | undefined;
  if (maximized) made.maximize();
  const remember = () => {
    clearTimeout(later);
    if (made.isDestroyed() || made.isMinimized() || made.isFullScreen()) return;
    const now = made.getNormalBounds();
    saveState(stateFile, { ...(same(now) ? box : now), maximized: made.isMaximized() });
  };
  const soon = () => {
    clearTimeout(later);
    later = setTimeout(remember, 500);
  };
  made.on('resize', soon);
  made.on('move', soon);
  made.on('close', (event) => {
    remember();
    if (!busy) return;
    const recording = busy === 'recording';
    const chosen = dialog.showMessageBoxSync(made, {
      type: 'question', noLink: true, defaultId: 0, cancelId: 0, title: 'UniNote',
      buttons: [recording ? 'Keep recording' : 'Keep going', recording ? 'Stop and close' : 'Close'],
      message: recording ? 'A recording is still going' : 'Your version 1 library is still coming over',
      detail: recording ? 'If you close UniNote now, the recording stops here. What was recorded so far is kept.' : 'If you close UniNote now, it carries on from the same place the next time.',
    });
    if (chosen === 1) busy = null;
    else {
      event.preventDefault();
      quitting = false;
    }
  });
  // A page can ask to stay open, which here would look like a close button that does nothing.
  made.webContents.on('will-prevent-unload', (event) => event.preventDefault());
  made.webContents.on('did-navigate', () => (busy = null));
  made.on('closed', () => {
    if (win === made) win = null;
  });
  void made.loadURL(HOME);
}

// The app never leaves its own origin. Ordinary web links open in the student's browser.
app.on('web-contents-created', (_event, contents) => {
  // The Moodle window has storage and rules of its own.
  if (contents.session !== session.defaultSession) return;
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
  if (!win || !fromPage(page, event)) return;
  const { background, symbols } = (colours ?? {}) as Record<string, unknown>;
  if (typeof background !== 'string' || typeof symbols !== 'string' || !COLOUR.test(background) || !COLOUR.test(symbols)) return;
  win.setBackgroundColor(background);
  if (process.platform !== 'darwin') win.setTitleBarOverlay({ color: background, symbolColor: symbols, height: HEADER - 1 });
});
ipcMain.on('busy', (event, what: unknown) => {
  if (fromPage(page, event)) busy = what === 'recording' || what === 'importing' ? what : null;
});

/** Files that were opened with the app and that the page has not asked for yet. */
let opened: string[] = [];
const openFiles = (paths: string[]) => {
  if (!paths.length) return;
  opened.push(...paths);
  tell(page, { type: 'files' });
};
answer(page, 'files:opened', async () => {
  const paths = opened;
  opened = [];
  return (await Promise.all(paths.slice(0, 200).map((p) => shelf.put(p)))).filter((f) => f !== null);
});
answer(page, 'files:read', (ref, offset) => shelf.read(ref, offset));

const google = registerGoogle(page, show);
registerAi(page, google);
registerShare(page, google);
registerV1(page, shelf, V1);
registerUpdates(page, () => busy !== null);
const moodle = registerMoodle(page, shelf);
answer(page, 'calendar', (link) => fetchCalendar(link, get, app.isPackaged ? undefined : process.env.UNINOTE_FAKE_MOODLE_URL));

/** Here and not in the page, because a page may only open this after a click inside it. */
const chooseFiles = async () => {
  if (!win) createWindow();
  const { filePaths } = await dialog.showOpenDialog(win!, { title: 'Add files', buttonLabel: 'Add', properties: ['openFile', 'multiSelections'] });
  openFiles(filePaths);
};

/** Choosing something from the menu on a Mac can come when every window is closed. */
const command = (what: DesktopCommand) => {
  if (win) return tell(page, { type: 'command', command: what });
  createWindow();
  win!.webContents.once('did-finish-load', () => setTimeout(() => tell(page, { type: 'command', command: what }), 1000));
};

// A Mac can hand over a file before the app is ready.
app.on('open-file', (event, file) => {
  event.preventDefault();
  openFiles([file]);
  if (app.isReady() && !win) createWindow();
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  openFiles(filesIn(process.argv.slice(app.isPackaged ? 1 : 2), process.cwd()));
  app.on('second-instance', (_event, argv, folder) => {
    if (win) show();
    else if (app.isReady()) createWindow();
    openFiles(filesIn(argv.slice(app.isPackaged ? 1 : 2), folder));
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' || quitting) app.quit();
  });
  app.on('before-quit', () => (quitting = true));
  let tidied = false;
  app.on('will-quit', (event) => {
    if (tidied) return;
    // What came from Moodle is in a temporary folder until it is in the library. Quitting again has to wait until
    // this event is over, or Electron ignores it.
    event.preventDefault();
    tidied = true;
    void Promise.race([moodle.forget().catch(() => undefined), new Promise((done) => setTimeout(done, 2000))]).then(() => setImmediate(() => app.quit()));
  });
  app.on('activate', () => {
    if (!win) createWindow();
  });
  void app.whenReady().then(() => {
    mkdirSync(app.getPath('userData'), { recursive: true });
    protocol.handle(SCHEME, (request) => serve(WEB_ROOT, request));
    // Only what the app uses, and only for the app itself. It records sound, and never the camera.
    const allowed = new Set(['media', 'clipboard-sanitized-write', 'persistent-storage', 'notifications', 'fullscreen']);
    session.defaultSession.setPermissionRequestHandler((_contents, permission, done, details) => {
      if (!allowed.has(permission) || !isOurs(details.requestingUrl)) return done(false);
      if (permission !== 'media') return done(true);
      const { mediaTypes = [] } = details as { mediaTypes?: string[] };
      if (!mediaTypes.length || mediaTypes.some((t) => t !== 'audio')) return done(false);
      // A Mac asks the student once, the first time they press Record.
      if (process.platform === 'darwin') void systemPreferences.askForMediaAccess('microphone').then(done, () => done(false));
      else done(true);
    });
    session.defaultSession.setPermissionCheckHandler((_contents, permission, origin, { mediaType }) => allowed.has(permission) && isOurs(origin) && mediaType !== 'video');
    Menu.setApplicationMenu(buildMenu(command, () => void chooseFiles()));
    createWindow();
  });
}
