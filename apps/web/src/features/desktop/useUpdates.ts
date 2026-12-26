import type { DesktopUpdate } from '@uninote/core';
import { useEffect, useState } from 'react';

export function useUpdates(): DesktopUpdate | null {
  const [update, setUpdate] = useState<DesktopUpdate | null>(null);
  useEffect(() => {
    let live = true;
    void window.uninote!.updates.now().then((u) => live && setUpdate((was) => was ?? u));
    const stop = window.uninote!.on((event) => event.type === 'update' && setUpdate(event.update));
    return () => {
      live = false;
      stop();
    };
  }, []);
  return update;
}
