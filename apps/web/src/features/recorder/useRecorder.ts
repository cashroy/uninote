import { useEffect, useState, useSyncExternalStore } from 'react';
import { useDb, useFiles } from '../../data';
import { recorderService } from './service';

/** The recorder, and how many seconds it has, which moves while it records. */
export function useRecorder() {
  const service = recorderService(useDb(), useFiles());
  const view = useSyncExternalStore(service.subscribe, service.get);
  const [, tick] = useState(0);
  const moving = view.phase === 'recording';
  useEffect(() => {
    if (!moving) return;
    const timer = setInterval(() => tick((n) => n + 1), 250);
    return () => clearInterval(timer);
  }, [moving]);
  return { service, ...view, seconds: service.seconds() };
}
