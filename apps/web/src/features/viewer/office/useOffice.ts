import { useEffect, useMemo, useState } from 'react';
import type { OfficeFormat, OfficeModel, OfficeReply } from './office.worker';

const GIVE_UP_MS = 45_000;

/** Opens an Office file in a worker. */
export function useOffice<F extends OfficeFormat>(blob: Blob, format: F): { model?: OfficeModel[F]; problem?: 'locked' | 'broken' } {
  const [state, setState] = useState<{ blob: Blob; model?: OfficeModel[F]; problem?: 'locked' | 'broken' }>({ blob });
  useEffect(() => {
    const worker = new Worker(new URL('./office.worker.ts', import.meta.url), { type: 'module' });
    const fail = () => setState({ blob, problem: 'broken' });
    const timer = setTimeout(() => {
      worker.terminate();
      fail();
    }, GIVE_UP_MS);
    worker.onerror = fail;
    worker.onmessage = ({ data }: MessageEvent<OfficeReply>) => {
      clearTimeout(timer);
      setState({ blob, ...(data as { model?: OfficeModel[F]; problem?: 'locked' | 'broken' }) });
      worker.terminate();
    };
    worker.postMessage({ blob, format });
    return () => {
      clearTimeout(timer);
      worker.terminate();
    };
  }, [blob, format]);
  return state.blob === blob ? state : {};
}

/** Addresses for pictures from inside a file, for as long as it is open. */
export function usePictures(images: Record<string, Blob> | undefined): Record<string, string> {
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!images) return;
    const made = Object.fromEntries(Object.entries(images).map(([path, blob]) => [path, URL.createObjectURL(blob)]));
    setUrls(made);
    return () => Object.values(made).forEach((u) => URL.revokeObjectURL(u));
  }, [images]);
  return useMemo(() => urls, [urls]);
}
