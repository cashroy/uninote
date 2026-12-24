/** Text without pages is split into parts of about this many characters, always at the end of a line. */
export const PART = 3000;

/** Reads bytes as text: Unicode when marked or valid, otherwise the old Western European set. */
export function decodeText(bytes: Uint8Array): string {
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes).replace(/\r\n?/g, '\n');
  } catch {
    return new TextDecoder('windows-1252').decode(bytes).replace(/\r\n?/g, '\n');
  }
}

/** Parts joined together are exactly the original, so the viewer can show them one after another. */
export function splitText(text: string): string[] {
  const parts: string[] = [];
  let at = 0;
  while (text.length - at > PART * 1.4) {
    const window = text.slice(at, at + PART * 1.4);
    // Best at a blank line, then at any line, then at a space, and in the middle of a word only if it must.
    let cut = window.lastIndexOf('\n\n') + 2;
    if (cut < PART * 0.5) cut = window.lastIndexOf('\n') + 1;
    if (cut < PART * 0.5) cut = window.lastIndexOf(' ') + 1;
    if (cut < PART * 0.5) cut = PART;
    parts.push(text.slice(at, at + cut));
    at += cut;
  }
  parts.push(text.slice(at));
  return parts;
}

/** A Jupyter notebook as Markdown. Outputs keep their text only. */
export function notebookToMarkdown(source: string): string {
  const joined = (v: unknown) => (Array.isArray(v) ? v.join('') : typeof v === 'string' ? v : '');
  const book = JSON.parse(source) as {
    cells?: { cell_type?: string; source?: unknown; outputs?: { text?: unknown; data?: Record<string, unknown> }[] }[];
    metadata?: { language_info?: { name?: string } };
  };
  const language = book.metadata?.language_info?.name ?? 'python';
  const fence = (text: string, lang = '') => `\`\`\`\`${lang}\n${text.replace(/\n$/, '')}\n\`\`\`\``;
  return (book.cells ?? [])
    .flatMap((c) => {
      const text = joined(c.source);
      if (c.cell_type !== 'code') return [text];
      const output = (c.outputs ?? []).map((o) => joined(o.text ?? o.data?.['text/plain'])).filter(Boolean).join('\n');
      return [fence(text, language), ...(output ? [fence(output)] : [])];
    })
    .join('\n\n');
}

/** Markdown as someone reads it, without the marks. For search and short previews. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/^ {0,3}(`{3,}|~{3,}).*$/gm, '')
    .replace(/^(?=.*(?:\||---))[ \t:|-]*-[ \t:|-]*$/gm, '')
    .replace(/!\[([^\]]*)\]\([^)\s]*(?:\s+"[^"]*")?\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)\s]*(?:\s+"[^"]*")?\)/g, '$1')
    .replace(/^ {0,3}#{1,6}\s+/gm, '')
    .replace(/^(\s*)(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/gm, '$1')
    .replace(/^ {0,3}>\s?/gm, '')
    .replace(/(\*\*|__|~~|`)(?=\S)(.+?)(?<=\S)\1/g, '$2')
    .replace(/(^|[^\w*])[*_](?=\S)([^*_\n]+?)(?<=\S)[*_](?!\w)/g, '$1$2')
    .replace(/\\([\\`*_{}[\]()#+\-.!|$~>])/g, '$1')
    .replace(/\|/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
