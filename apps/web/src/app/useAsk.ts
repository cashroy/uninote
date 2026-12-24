import { useEffect, useState } from 'react';
import type { AskContext, AskResult } from './feature';
import { ASK_PROVIDERS } from './features';

/** Results from every feature that can find things, in feature order. */
export function useFind(query: string, { paperId }: AskContext): AskResult[] {
  const [results, setResults] = useState<AskResult[]>([]);
  const text = query.trim();
  useEffect(() => {
    if (!text) {
      setResults([]);
      return;
    }
    const stop = new AbortController();
    const timer = setTimeout(async () => {
      const found = await Promise.all(
        ASK_PROVIDERS.map(async (p) => {
          try {
            return (await p.find?.(text, { paperId }, stop.signal)) ?? [];
          } catch (error) {
            // One broken source must not take the others down.
            if (!stop.signal.aborted) console.error(error);
            return [];
          }
        }),
      );
      if (!stop.signal.aborted) setResults(found.flat());
    }, 60);
    return () => {
      stop.abort();
      clearTimeout(timer);
    };
  }, [text, paperId]);
  return results;
}
