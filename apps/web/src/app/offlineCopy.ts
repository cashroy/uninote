/** The parts of the browser that are used, so that a test can stand in for them. */
export interface OfflineParts {
  registration(): Promise<{ active: unknown; waiting: unknown; installing: Pick<ServiceWorker, 'postMessage'> | null } | undefined>;
  /** How many files have been saved so far. */
  saved(): Promise<number>;
  register(): Promise<unknown>;
  /** Whether it makes sense to try now. */
  ready(): boolean;
}

const LOOK_EVERY = 5_000;
/** How long nothing may be saved before each new start. A large file on a slow connection needs some time. */
const PATIENCE = [20_000, 60_000, 180_000];

/**
 * Makes sure that the first offline copy gets finished. It can stop halfway, on a download that never ends, or in Safari's
 * engine when the page changes meanwhile. Until now that lasted until the app was opened again. Taking the worker away does
 * not help, because the browser puts that in a queue behind the try that is stuck. So the worker is asked to give up what
 * it has open (public/sw-start-over.js), and the browser to start again. The files that were saved are kept.
 *
 * Only ever for a first copy. One that works is never touched, even if a newer one is stuck. Returns how to stop.
 */
export function finishOfflineCopy(parts: OfflineParts): () => void {
  let last = -1;
  let since = Date.now();
  let tries = 0;
  let busy = false;
  let gaveUp = false;
  // Not waited for: it can take as long as the copy does.
  const register = () => void parts.register().catch(() => undefined);
  const stop = () => clearInterval(timer);
  const look = async () => {
    const found = await parts.registration();
    if (found?.active || found?.waiting) return stop();
    if (!found && gaveUp) {
      // The browser took the last request as part of the try that just ended, so it needs another.
      gaveUp = false;
      since = Date.now();
      return register();
    }
    const saved = await parts.saved();
    if (saved !== last || !parts.ready()) {
      last = saved;
      since = Date.now();
      return;
    }
    if (Date.now() - since < PATIENCE[tries]!) return;
    if (++tries === PATIENCE.length) stop();
    since = Date.now();
    found?.installing?.postMessage('start-over');
    gaveUp = !!found?.installing;
    register();
  };
  const timer = setInterval(() => {
    if (busy) return;
    busy = true;
    // Without an offline copy the app still works online, so nothing here is worth a message.
    void look().catch(() => undefined).finally(() => (busy = false));
  }, LOOK_EVERY);
  return stop;
}

export const browserParts = (): OfflineParts => {
  const scope = import.meta.env.BASE_URL;
  return {
    registration: () => navigator.serviceWorker.getRegistration(scope),
    saved: async () => {
      const names = (await caches.keys()).filter((n) => n.includes('precache'));
      return (await Promise.all(names.map(async (n) => (await (await caches.open(n)).keys()).length))).reduce((a, b) => a + b, 0);
    },
    register: () => navigator.serviceWorker.register(`${scope}sw.js`, { scope }),
    ready: () => navigator.onLine && document.visibilityState === 'visible',
  };
};
