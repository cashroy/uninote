import { Button } from '@uninote/ui';
import { useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import { Extra } from './lazy';
import { browserParts, finishOfflineCopy } from './offlineCopy';
import styles from './Shell.module.css';

const HOUR = 3_600_000;
const desktopBar = () => import('../features/desktop/UpdateBar');

/**
 * Keeps a copy of the app on the device so it opens offline, and says when a newer one is ready.
 * It never reloads by itself, because that could interrupt someone writing. The desktop app has its
 * own updater, and only the bar is in the same place.
 */
export function UpdatePrompt() {
  const [ready, setReady] = useState(false);
  const update = useRef<(reload?: boolean) => Promise<void>>(undefined);
  useEffect(() => {
    if (window.uninote || !import.meta.env.PROD) return;
    let registration: ServiceWorkerRegistration | undefined;
    let last = Date.now();
    update.current = registerSW({
      onNeedRefresh: () => setReady(true),
      onRegisteredSW: (_url, r) => (registration = r),
    });
    const stopWatching = 'serviceWorker' in navigator ? finishOfflineCopy(browserParts()) : undefined;
    // An installed app can stay open for weeks, so look again when it comes back to the front.
    const check = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < HOUR) return;
      last = Date.now();
      registration?.update().catch(() => undefined);
    };
    document.addEventListener('visibilitychange', check);
    const timer = setInterval(check, HOUR);
    return () => {
      document.removeEventListener('visibilitychange', check);
      clearInterval(timer);
      stopWatching?.();
    };
  }, []);
  return (
    <div role="status">
      {window.uninote && <Extra load={desktopBar} />}
      {ready && (
        <div className={styles.update}>
          <span>A new version of UniNote is ready.</span>
          <Button size="sm" onClick={() => void update.current?.(true)}>Reload</Button>
          <Button size="sm" variant="quiet" onClick={() => setReady(false)}>Later</Button>
        </div>
      )}
    </div>
  );
}
