const KEY = 'uninote.lastPaper';

/** Which paper to open from the Papers tab. Only a convenience, so losing it is fine. */
export function rememberPaper(id: string) {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    // Storage is blocked.
  }
}
export function lastPaper(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}
