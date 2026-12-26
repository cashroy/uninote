/**
 * Where words typed just before closing wait for the next start. Each library has its own, because someone else's
 * library may be the next one to open on this computer.
 */
const DRAFT = 'uninote.draft.';
export const draftKey = (library: string, id: string) => `${DRAFT}${library}.${id}`;
export const draftKeys = (library: string) => Object.keys(localStorage).filter((k) => k.startsWith(draftKey(library, '')));

/** For a library that was removed from this device. */
export function forgetDrafts(library: string) {
  for (const key of draftKeys(library)) localStorage.removeItem(key);
}
