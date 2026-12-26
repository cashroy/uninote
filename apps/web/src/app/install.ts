import { useSyncExternalStore } from 'react';

/** What Chrome and Edge give a page that can be installed. Not in the browser's own types. */
interface InstallEvent extends Event {
  prompt(): Promise<unknown>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let offer: InstallEvent | null = null;
const listeners = new Set<() => void>();
const say = () => [...listeners].forEach((l) => l());

/** Started before anything is drawn, because the browser offers this once and early. */
export function watchInstall() {
  addEventListener('beforeinstallprompt', (event) => {
    // Keeps the browser from putting its own bar over the page. There is a button in Settings instead.
    event.preventDefault();
    offer = event as InstallEvent;
    say();
  });
  addEventListener('appinstalled', () => {
    offer = null;
    say();
  });
}

export const isApple = (): boolean => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isAndroid = (): boolean => /Android/.test(navigator.userAgent);
export const isInstalled = (): boolean => !!window.uninote || matchMedia('(display-mode: standalone)').matches;

/** Asks the browser to install UniNote, or null when it does not offer that now. */
export function useInstall(): (() => Promise<boolean>) | null {
  const event = useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, () => offer);
  if (!event) return null;
  return async () => {
    await event.prompt();
    // It can only be used once. If they said no, the browser may offer it again on a later visit.
    offer = null;
    say();
    return (await event.userChoice).outcome === 'accepted';
  };
}
