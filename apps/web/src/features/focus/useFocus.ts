import { useEffect, useState, useSyncExternalStore } from 'react';
import { useDb } from '../../data';
import { focusService } from './timer';

/** The running session, and the time now, which moves every second while one runs. */
export function useFocus() {
  const service = focusService(useDb());
  const view = useSyncExternalStore(service.subscribe, service.get);
  const [now, setNow] = useState(() => Date.now());
  const running = !!view.timer && !view.timer.pausedAt;
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    if (!running) return;
    const timer = setInterval(tick, 500);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [running, view.timer]);
  return { service, ...view, now };
}
