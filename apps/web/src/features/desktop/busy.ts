/** Tells the main process what must not be cut short, so that closing the window asks first. */
const now = new Set<'recording' | 'importing'>();

export function setBusy(what: 'recording' | 'importing', on: boolean) {
  if (now.has(what) === on) return;
  if (on) now.add(what);
  else now.delete(what);
  window.uninote?.setBusy(now.has('recording') ? 'recording' : now.has('importing') ? 'importing' : null);
}
export const isBusy = () => now.size > 0;
