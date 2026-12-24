/**
 * A small XML reader for Office files. It works in a web worker, where the browser has none.
 * Document types and custom entities are ignored on purpose, so a file cannot use them to
 * fetch anything or to blow up in size.
 */
export interface Xml {
  /** Without its prefix: `w:p` is `p`. */
  name: string;
  /** Prefixes are dropped too, except `r:`, which would clash (`id` and `r:id`). */
  attrs: Record<string, string>;
  kids: (Xml | string)[];
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const MAX_DEPTH = 400;

export function decode(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, code: string) => {
    if (code[0] !== '#') return NAMED[code] ?? all;
    const point = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : '';
  });
}

const local = (name: string) => name.slice(name.indexOf(':') + 1);

export function parseXml(source: string): Xml {
  const root: Xml = { name: '', attrs: {}, kids: [] };
  const stack = [root];
  let at = 0;
  while (at < source.length) {
    const open = source.indexOf('<', at);
    const top = stack[stack.length - 1]!;
    const text = open < 0 ? source.slice(at) : source.slice(at, open);
    if (text) top.kids.push(decode(text));
    if (open < 0) break;
    if (source.startsWith('<!--', open)) {
      at = after(source, '-->', open);
    } else if (source.startsWith('<![CDATA[', open)) {
      const end = source.indexOf(']]>', open);
      top.kids.push(source.slice(open + 9, end < 0 ? undefined : end));
      at = after(source, ']]>', open);
    } else if (source[open + 1] === '?' || source[open + 1] === '!') {
      at = after(source, '>', open);
    } else if (source[open + 1] === '/') {
      if (stack.length > 1) stack.pop();
      at = after(source, '>', open);
    } else {
      // An attribute value may contain ">".
      let end = open + 1;
      let quote = '';
      for (; end < source.length; end++) {
        const c = source[end]!;
        if (quote) quote = c === quote ? '' : quote;
        else if (c === '"' || c === "'") quote = c;
        else if (c === '>') break;
      }
      const closed = source[end - 1] === '/';
      const inside = source.slice(open + 1, closed ? end - 1 : end);
      const space = inside.search(/\s/);
      const node: Xml = { name: local(space < 0 ? inside : inside.slice(0, space)), attrs: {}, kids: [] };
      if (space > 0) {
        for (const m of inside.slice(space).matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
          const name = m[1]!;
          if (name.startsWith('xmlns')) continue;
          node.attrs[name.startsWith('r:') ? name : local(name)] = decode(m[2] ?? m[3] ?? '');
        }
      }
      top.kids.push(node);
      if (!closed) {
        if (stack.length > MAX_DEPTH) throw new Error('This document is nested too deeply to open.');
        stack.push(node);
      }
      at = end + 1;
    }
  }
  return root;
}

function after(source: string, mark: string, from: number): number {
  const at = source.indexOf(mark, from);
  return at < 0 ? source.length : at + mark.length;
}

export const elements = (node: Xml | undefined, name?: string): Xml[] =>
  (node?.kids.filter((k) => typeof k !== 'string' && (!name || k.name === name)) as Xml[] | undefined) ?? [];

/** Follows child names down: `child(sp, 'spPr', 'xfrm')`. */
export function child(node: Xml | undefined, ...path: string[]): Xml | undefined {
  let at = node;
  for (const name of path) at = at?.kids.find((k): k is Xml => typeof k !== 'string' && k.name === name);
  return at;
}

export function* descendants(node: Xml | undefined, name: string): Generator<Xml> {
  for (const kid of node?.kids ?? []) {
    if (typeof kid === 'string') continue;
    if (kid.name === name) yield kid;
    yield* descendants(kid, name);
  }
}

export const textOf = (node: Xml | undefined): string =>
  node?.kids.map((k) => (typeof k === 'string' ? k : textOf(k))).join('') ?? '';

/** `<w:b/>` is on, `<w:b w:val="0"/>` is off, and nothing at all is undefined. */
export function flag(node: Xml | undefined): boolean | undefined {
  if (!node) return undefined;
  return !['0', 'false', 'off', 'none'].includes(node.attrs.val ?? '1');
}
