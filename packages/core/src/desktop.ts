/** What the desktop app adds to the page, as `window.uninote`. Absent in a browser. */
export interface DesktopBridge {
  readonly platform: 'win32' | 'darwin' | 'linux';
  readonly version: string;
  /** Colours the Windows window buttons to match the app. */
  setTitleBar(colours: { background: string; symbols: string }): void;
}

declare global {
  interface Window {
    readonly uninote?: DesktopBridge;
  }
}
