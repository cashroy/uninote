import { useSyncExternalStore } from 'react';
import { useDb, useFiles } from '../../data';
import { aiService } from './service';

/** Which AI is used, whether it can be, and the way to ask it for something. Shared by Ask, Make and Scan. */
export function useAi() {
  const ai = aiService(useDb(), useFiles());
  return { ai, ...useSyncExternalStore(ai.subscribe, ai.get) };
}
