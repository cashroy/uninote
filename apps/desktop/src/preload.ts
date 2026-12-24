import type { DesktopBridge } from '@uninote/core';
import { contextBridge, ipcRenderer } from 'electron';

/**
 * Everything the page can reach. Keep it to small, named actions: never pass through a channel name,
 * a file path or a command. The main process checks who is asking and what they sent.
 */
const bridge: DesktopBridge = {
  platform: process.platform as DesktopBridge['platform'],
  version: process.argv.find((a) => a.startsWith('--uninote-version='))?.split('=')[1] ?? '',
  google: {
    signIn: () => ipcRenderer.invoke('google:sign-in'),
    cancel: () => ipcRenderer.invoke('google:cancel'),
    token: () => ipcRenderer.invoke('google:token'),
    signOut: () => ipcRenderer.invoke('google:sign-out'),
    forget: () => ipcRenderer.invoke('google:forget'),
  },
  setTitleBar: (colours) => ipcRenderer.send('title-bar', { background: colours.background, symbols: colours.symbols }),
};

contextBridge.exposeInMainWorld('uninote', bridge);
