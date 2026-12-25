import { isApple, isInstalled } from './install';

/** Asks the browser not to clear this data when space runs low. May show a prompt in some browsers. */
export async function keepStorage(): Promise<boolean> {
  try {
    return (await navigator.storage.persisted()) || (await navigator.storage.persist());
  } catch {
    return false;
  }
}

export async function isPersisted(): Promise<boolean | undefined> {
  try {
    return await navigator.storage.persisted();
  } catch {
    return undefined;
  }
}

/** Safari on iPhone or iPad, not opened from the Home Screen. Safari may clear its data after a week unused. */
export function isUninstalledIos(): boolean {
  return isApple() && !isInstalled();
}
