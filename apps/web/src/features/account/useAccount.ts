import { useSyncExternalStore } from 'react';
import { useDb, useFiles } from '../../data';
import { accountService } from './service';

/** Sign-in and sync state, and what can be done about them. */
export function useAccount() {
  const service = accountService(useDb(), useFiles());
  return { service, ...useSyncExternalStore(service.subscribe, service.get) };
}
