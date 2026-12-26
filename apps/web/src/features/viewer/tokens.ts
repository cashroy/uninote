import { common, createLowlight } from 'lowlight';

const lowlight = createLowlight(common);
const NAMES: Record<string, string> = {
  mjs: 'javascript', cjs: 'javascript', kts: 'kotlin', htm: 'xml', html: 'xml', yml: 'yaml', h: 'c', hpp: 'cpp', cc: 'cpp', cxx: 'cpp', m: 'objectivec', ps1: 'bash', zsh: 'bash',
  toml: 'ini', cfg: 'ini', conf: 'ini', make: 'makefile', gradle: 'java', jsx: 'javascript', tsx: 'typescript',
};

export type Token = [text: string, className: string];
interface Node {
  type: string;
  value?: string;
  children?: Node[];
  properties?: { className?: unknown };
}

/** Code as coloured pieces that join back into exactly the same text. */
export function tokensOf(text: string, language: string): Token[] {
  const name = NAMES[language] ?? language;
  if (!lowlight.registered(name)) return [[text, '']];
  const out: Token[] = [];
  const walk = (node: Node, className: string) => {
    if (node.type === 'text') out.push([node.value ?? '', className]);
    const own = Array.isArray(node.properties?.className) ? node.properties.className.join(' ') : className;
    for (const child of node.children ?? []) walk(child, own);
  };
  walk(lowlight.highlight(name, text) as unknown as Node, '');
  return out;
}

/** The same pieces, cut where the text is cut into parts. */
export function cutTokens(tokens: readonly Token[], lengths: readonly number[]): Token[][] {
  const out: Token[][] = lengths.map(() => []);
  let part = 0;
  let room = lengths[0] ?? 0;
  for (const [text, className] of tokens) {
    let rest = text;
    while (rest) {
      while (room === 0 && part < lengths.length - 1) room = lengths[++part]!;
      const take = part === lengths.length - 1 ? rest.length : Math.min(room, rest.length);
      out[part]!.push([rest.slice(0, take), className]);
      rest = rest.slice(take);
      room -= take;
    }
  }
  return out;
}
