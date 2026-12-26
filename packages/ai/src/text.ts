/** Small tools for text that comes from documents and models. Neither can be trusted. */

const encoder = new TextEncoder();
export const byteLength = (text: string): number => encoder.encode(text).length;

/** Without characters that are invisible or reorder text, which can hide instructions from the reader. */
export const visible = (text: string): string =>
  // eslint-disable-next-line no-control-regex
  text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u00ad\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff\u{e0000}-\u{e007f}]/gu, '');

/** Addresses lose the part that makes them a link: `https://x.org/a` becomes `x.org/a`. */
export function withoutAddresses(text: string): string {
  // Again until nothing changes: taking the middle out of `hthttps://tps://x.org` would leave a new one.
  for (let out = text; ; text = out) if ((out = text.replace(/[a-z][a-z0-9+.-]*:\/\/|\b(?:https?|ftp|mailto|uninote|javascript|data|file|blob):(?=\S)/gi, '')) === text) return out;
}

/**
 * One field written by a model, such as the front of a card. Links and pictures in it stop being links
 * and pictures, even where it is later shown as Markdown.
 */
export function plainField(value: unknown, max = 2000): string {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  return withoutAddresses(visible(String(value))).replace(/!\[/g, '[').replace(/\](?=[(:[])/g, '] ').trim().slice(0, max);
}

/** Cuts at the end of a sentence or word where it can. */
export function cutToBytes(text: string, max: number): string {
  if (byteLength(text) <= max) return text;
  let [low, high] = [0, text.length];
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (byteLength(text.slice(0, mid)) <= max) low = mid;
    else high = mid - 1;
  }
  const cut = text.slice(0, low);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('\n'));
  return end > low * 0.6 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, '') || cut;
}

/**
 * Reads JSON from a model. Allows a code fence or a few words around it, and mends LaTeX whose
 * backslashes were not doubled (`\frac` is otherwise read as a form feed and `rac`).
 */
export function readJson(text: string): unknown {
  const start = text.search(/[{[]/);
  const end = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'));
  if (start < 0 || end < start) throw new Error('the reply was not JSON');
  const body = text.slice(start, end + 1);
  const mended = body.replace(/\\(\\|"|u[0-9a-fA-F]{4}|[a-zA-Z]+|[\s\S])/g, (all, next: string) => {
    if (next === '\\' || next === '"' || next === '/' || /^u[0-9a-fA-F]{4}$/.test(next)) return all;
    if (LATEX.test(next)) return `\\\\${next}`;
    return /^[bfnrt]/.test(next) ? all : `\\\\${next}`;
  });
  try {
    return JSON.parse(mended);
  } catch {
    throw new Error('the reply was not valid JSON');
  }
}
// Commands that begin like a JSON escape. None is an English word after a line break or tab, once its first letter is gone.
const LATEX = /^(?:beta|bar|big[a-z]*|binom|begin|boldsymbol|bullet|bot|frac|forall|flat|neq?|nu|nabla|not|notin|neg|rho|right[a-z]*|rangle|rceil|rfloor|rm|theta|times|text[a-z]*|tan|tanh|tau|to|top|tfrac|triangle|tilde)$/;
