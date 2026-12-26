import { toTex } from './math';
import { OfficePackage, safeLink } from './package';
import { child, elements, flag, textOf, type Xml } from './xml';

export interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  position?: 'super' | 'sub';
  href?: string;
  /** Path of the picture inside the file. */
  image?: string;
  alt?: string;
  /** LaTeX. */
  math?: string;
}
export type Block =
  | { type: 'text'; runs: Run[]; heading?: number; list?: { label: string; depth: number }; align?: 'center' | 'right' }
  | { type: 'table'; rows: { blocks: Block[]; span: number }[][] };

export interface WordDocument {
  /** Split at Word's own page breaks when it saved them. Otherwise into parts of a readable size. */
  unit: 'page' | 'part';
  pages: Block[][];
  images: Record<string, Blob>;
}

const PART_LENGTH = 3000;

interface Level {
  format: string;
  text: string;
  start: number;
}

export function readWord(bytes: Uint8Array, options: { images: boolean }): WordDocument {
  const file = new OfficePackage(bytes);
  const main = file.main();
  const relations = file.relations(main);
  const near = (type: string) => {
    const path = [...relations.values()].find((r) => r.type === type)?.target;
    return path ? file.xml(path) : undefined;
  };
  const body = child(file.xml(main), 'document', 'body');
  if (!body) throw new Error('This Word file has no text in it.');
  const heading = headings(near('styles'));
  const numbers = numbering(near('numbering'));
  const images: Record<string, Blob> = {};
  const pages: Block[][] = [[]];
  let realPages = false;
  const turn = () => {
    realPages = true;
    if (pages[pages.length - 1]!.length) pages.push([]);
  };

  const runsOf = (parent: Xml, href?: string): Run[] =>
    elements(parent).flatMap((n): Run[] => {
      if (n.name === 'hyperlink') return runsOf(n, safeLink(relations.get(n.attrs['r:id'] ?? '')?.target) ?? href);
      if (n.name === 'oMath' || n.name === 'oMathPara') return [{ text: '', math: toTex(n) }];
      if (['ins', 'smartTag', 'sdt', 'sdtContent', 'fldSimple'].includes(n.name)) return runsOf(n, href);
      if (n.name !== 'r') return [];
      const props = child(n, 'rPr');
      const align = child(props, 'vertAlign')?.attrs.val;
      const style: Omit<Run, 'text'> = {
        ...(flag(child(props, 'b')) ? { bold: true } : {}),
        ...(flag(child(props, 'i')) ? { italic: true } : {}),
        ...(flag(child(props, 'u')) ? { underline: true } : {}),
        ...(flag(child(props, 'strike')) ? { strike: true } : {}),
        ...(align === 'superscript' ? { position: 'super' as const } : align === 'subscript' ? { position: 'sub' as const } : {}),
        ...(href ? { href } : {}),
      };
      if (flag(child(props, 'vanish'))) return [];
      const out: Run[] = [];
      const add = (text: string) => {
        const last = out[out.length - 1];
        if (last && !last.image) last.text += text;
        else out.push({ text, ...style });
      };
      const visit = (nodes: Xml[]) => {
        for (const k of nodes) {
          if (k.name === 't') add(textOf(k));
          else if (k.name === 'tab') add('\t');
          else if (k.name === 'noBreakHyphen') add('-');
          else if (k.name === 'br' && k.attrs.type !== 'page') add('\n');
          else if (k.name === 'AlternateContent') visit(elements(child(k, 'Choice')));
          else if (k.name === 'drawing' || k.name === 'pict') {
            const path = picture(k);
            if (path) out.push({ text: '', image: path.path, alt: path.alt });
          }
        }
      };
      visit(elements(n));
      return out;
    });

  const picture = (n: Xml): { path: string; alt: string } | undefined => {
    let id = '';
    let alt = '';
    const look = (x: Xml) => {
      if (x.name === 'docPr') alt = x.attrs.descr ?? '';
      if (x.name === 'blip') id ||= x.attrs['r:embed'] ?? '';
      if (x.name === 'imagedata') id ||= x.attrs['r:id'] ?? '';
      elements(x).forEach(look);
    };
    look(n);
    const found = relations.get(id);
    // A picture kept on the web is never fetched.
    if (!found || found.external) return undefined;
    if (options.images && !(found.target in images)) {
      const blob = file.image(found.target);
      if (blob) images[found.target] = blob;
    }
    return { path: found.target, alt };
  };

  const paragraph = (p: Xml): Block | undefined => {
    const props = child(p, 'pPr');
    const styleId = child(props, 'pStyle')?.attrs.val ?? '';
    const style = heading.get(styleId);
    const runs = runsOf(p);
    if (!runs.some((r) => r.text.trim() || r.image || r.math)) return undefined;
    const num = child(props, 'numPr') ?? style?.numPr;
    const list = num && numbers(child(num, 'numId')?.attrs.val, Number(child(num, 'ilvl')?.attrs.val ?? 0));
    const align = child(props, 'jc')?.attrs.val;
    return {
      type: 'text', runs,
      ...(style?.level ? { heading: style.level } : {}),
      ...(list ? { list } : {}),
      ...(align === 'center' || align === 'right' ? { align } : {}),
    };
  };

  const breaksBefore = (p: Xml): boolean => {
    if (flag(child(p, 'pPr', 'pageBreakBefore'))) return true;
    return elements(p, 'r').some((r) => child(r, 'lastRenderedPageBreak') || elements(r, 'br').some((b) => b.attrs.type === 'page'));
  };

  const blocks = (parent: Xml, top: boolean): Block[] => {
    const out: Block[] = [];
    const put = (block: Block | undefined) => {
      if (block) (top ? pages[pages.length - 1]! : out).push(block);
    };
    for (const n of elements(parent)) {
      if (n.name === 'p') {
        if (top && breaksBefore(n)) turn();
        put(paragraph(n));
      } else if (n.name === 'tbl') {
        put({
          type: 'table',
          rows: elements(n, 'tr').map((row) =>
            elements(row, 'tc').map((cell) => ({
              blocks: blocks(cell, false),
              span: Math.min(50, Number(child(cell, 'tcPr', 'gridSpan')?.attrs.val ?? 1)),
            })),
          ),
        });
      } else if (n.name === 'sdt') {
        out.push(...blocks(child(n, 'sdtContent') ?? n, top));
      } else if (n.name === 'ins') {
        out.push(...blocks(n, top));
      }
    }
    return out;
  };
  blocks(body, true);

  const kept = pages.filter((p) => p.length);
  return realPages && kept.length > 1
    ? { unit: 'page', pages: kept, images }
    : { unit: 'part', pages: intoParts(kept.flat()), images };
}

/** Starts a new part at a heading once there is enough text, or at any paragraph when there is far too much. */
function intoParts(blocks: Block[]): Block[][] {
  const parts: Block[][] = [[]];
  let length = 0;
  for (const block of blocks) {
    const isHeading = block.type === 'text' && !!block.heading;
    if (length > PART_LENGTH * 1.5 || (length > PART_LENGTH * 0.6 && isHeading)) {
      parts.push([]);
      length = 0;
    }
    parts[parts.length - 1]!.push(block);
    length += blockText(block).length;
  }
  return parts;
}

export function blockText(block: Block): string {
  if (block.type === 'table') return block.rows.map((r) => r.map((c) => c.blocks.map(blockText).join(' ')).join('\t')).join('\n');
  return `${block.list ? `${block.list.label} ` : ''}${block.runs.map((r) => r.math ?? r.text).join('')}`;
}

function headings(styles: Xml | undefined) {
  const all = new Map(elements(child(styles, 'styles'), 'style').map((s) => [s.attrs.styleId ?? '', s]));
  const found = new Map<string, { level: number; numPr: Xml | undefined }>();
  for (const id of all.keys()) {
    let style = all.get(id);
    let level = 0;
    let numPr: Xml | undefined;
    for (let guard = 0; style && guard < 12; guard++) {
      const name = child(style, 'name')?.attrs.val?.toLowerCase() ?? '';
      const outline = child(style, 'pPr', 'outlineLvl')?.attrs.val;
      numPr ??= child(style, 'pPr', 'numPr');
      if (!level) {
        if (name === 'title') level = 1;
        else if (/^heading \d/.test(name)) level = Number(name.slice(8));
        else if (outline !== undefined && Number(outline) < 9) level = Number(outline) + 1;
      }
      style = all.get(child(style, 'basedOn')?.attrs.val ?? '');
    }
    found.set(id, { level: Math.min(level, 6), numPr });
  }
  return found;
}

/** Works out the label in front of each list item, counting as it goes. */
function numbering(xml: Xml | undefined) {
  const root = child(xml, 'numbering');
  const abstract = new Map(
    elements(root, 'abstractNum').map((a) => [
      a.attrs.abstractNumId,
      new Map(
        elements(a, 'lvl').map((l): [number, Level] => [
          Number(l.attrs.ilvl),
          {
            format: child(l, 'numFmt')?.attrs.val ?? 'decimal', text: child(l, 'lvlText')?.attrs.val ?? '%1.',
            start: Number(child(l, 'start')?.attrs.val ?? 1),
          },
        ]),
      ),
    ]),
  );
  const nums = new Map(elements(root, 'num').map((n) => [n.attrs.numId, child(n, 'abstractNumId')?.attrs.val]));
  const counters = new Map<string, number[]>();
  return (numId: string | undefined, depth: number): { label: string; depth: number } | undefined => {
    if (!numId || numId === '0') return undefined;
    const levels = abstract.get(nums.get(numId));
    const level = levels?.get(depth);
    if (!level || level.format === 'bullet') return { label: '•', depth };
    if (level.format === 'none') return undefined;
    const counts = counters.get(numId) ?? [];
    counts[depth] = (counts[depth] ?? level.start - 1) + 1;
    counts.length = depth + 1;
    counters.set(numId, counts);
    const label = level.text.replace(/%(\d)/g, (_, n: string) => {
      const at = Number(n) - 1;
      return countAs(counts[at] ?? levels?.get(at)?.start ?? 1, levels?.get(at)?.format ?? 'decimal');
    });
    return { label, depth };
  };
}

export function countAs(n: number, format: string): string {
  const lower = format.startsWith('lower') || format.endsWith('Lc');
  if (/roman/i.test(format)) {
    let out = '';
    for (const [value, sign] of [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']] as const) {
      while (n >= value && out.length < 20) {
        out += sign;
        n -= value;
      }
    }
    return lower ? out.toLowerCase() : out;
  }
  if (/letter|alpha/i.test(format)) {
    const letter = String.fromCharCode(65 + ((n - 1) % 26)).repeat(Math.min(5, Math.floor((n - 1) / 26) + 1));
    return lower ? letter.toLowerCase() : letter;
  }
  return String(n);
}
