import type { DesktopBridge, DesktopEvent } from '@uninote/core';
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
  ai: {
    send: (library, id, action, body) => ipcRenderer.invoke('ai:send', library, id, action, body),
    stop: (id) => ipcRenderer.invoke('ai:stop', id),
    saveKey: (library, owner, key) => ipcRenderer.invoke('ai:save-key', library, owner, key),
    hasKey: (library, owner) => ipcRenderer.invoke('ai:has-key', library, owner),
    removeKey: (library, owner) => ipcRenderer.invoke('ai:remove-key', library, owner),
  },
  files: {
    opened: () => ipcRenderer.invoke('files:opened'),
    read: (ref, offset) => ipcRenderer.invoke('files:read', ref, offset),
  },
  v1: {
    look: () => ipcRenderer.invoke('v1:look'),
    pick: () => ipcRenderer.invoke('v1:pick'),
  },
  updates: {
    now: () => ipcRenderer.invoke('updates:now'),
    check: () => ipcRenderer.invoke('updates:check'),
    restart: () => ipcRenderer.invoke('updates:restart'),
    openDownloads: () => ipcRenderer.invoke('updates:open-downloads'),
  },
  moodle: {
    open: (address) => ipcRenderer.invoke('moodle:open', address),
    courses: () => ipcRenderer.invoke('moodle:courses'),
    files: (courseId) => ipcRenderer.invoke('moodle:files', courseId),
    fetch: (fileId) => ipcRenderer.invoke('moodle:fetch', fileId),
    close: () => ipcRenderer.invoke('moodle:close'),
  },
  calendar: (link) => ipcRenderer.invoke('calendar', link),
  share: (action, body) => ipcRenderer.invoke('share', action, body),
  setTitleBar: (colours) => ipcRenderer.send('title-bar', { background: colours.background, symbols: colours.symbols }),
  setBusy: (what) => ipcRenderer.send('busy', what),
  on: (listener) => {
    // The page gets what was said, and never Electron's own event, which could reach further.
    const hear = (_event: unknown, said: DesktopEvent) => listener(said);
    ipcRenderer.on('event', hear);
    return () => void ipcRenderer.removeListener('event', hear);
  },
};

contextBridge.exposeInMainWorld('uninote', bridge);
