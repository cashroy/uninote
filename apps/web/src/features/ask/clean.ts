import { visible, withoutAddresses } from '@uninote/ai';
import { Fragment, type Mark, type Node, type Schema } from 'prosemirror-model';
import { parseMarkdown, toMarkdown } from '../notes/markdown';
import { itemHref } from '../notes/pictures';

/** Where a source opens. */
export interface Place {
  itemId: string;
  page: number | null;
}
const hrefOf = ({ itemId, page }: Place) => `${itemHref(itemId)}${page ? `?page=${page}` : ''}`;
const REFERENCE = /\[\s*S\s?\d{1,3}(?:\s*[,;]\s*S?\s?\d{1,3})*\s*\]/gi;

/**
 * Markdown from a model, made safe to show and to keep. A document can talk a model into writing links or
 * pictures that carry the student's words somewhere, so every link and picture is taken out, and web
 * addresses stop being links. The only links left are the ones made here, from `[S1]` to that source.
 *
 * `used` says which sources were named, numbered in the order they come up.
 */
export function cleanMarkdown(written: string, places: readonly Place[] = []): { body: string; used: number[] } {
  const used: number[] = [];
  const doc = parseMarkdown(visible(written));
  const { schema } = doc.type;

  const refer = (found: string): Node[] =>
    [...found.matchAll(/\d+/g)].flatMap((m) => {
      const at = Number(m[0]) - 1;
      const place = places[at];
      // A source that was never given.
      if (!place) return [];
      if (!used.includes(at)) used.push(at);
      return [schema.text(`[${used.indexOf(at) + 1}]`, [schema.marks.link!.create({ href: hrefOf(place) })])];
    });
  const cleanText = (node: Node): Node[] => {
    const marks = node.marks.filter((m) => m.type.name !== 'link');
    if (marks.some((m) => m.type.name === 'code')) return [node.mark(marks)];
    const out: Node[] = [];
    const add = (text: string) => {
      const plain = withoutAddresses(text);
      if (plain) out.push(schema.text(plain, marks));
    };
    let at = 0;
    if (places.length) {
      for (const m of node.text!.matchAll(REFERENCE)) {
        add(node.text!.slice(at, m.index));
        out.push(...refer(m[0]));
        at = m.index + m[0].length;
      }
    }
    add(node.text!.slice(at));
    return out;
  };
  const clean = (node: Node): Node[] => {
    if (node.isText) return cleanText(node);
    if (node.type.name === 'image') return node.attrs.alt ? words(schema, withoutAddresses(String(node.attrs.alt)), node.marks) : [];
    if (node.isLeaf) return [node.mark(node.marks.filter((m) => m.type.name !== 'link'))];
    if (node.type.spec.code) return [node];
    const children: Node[] = [];
    // Joined first, or an address split over two pieces of text would be missed.
    let run = '';
    let marks: readonly Mark[] = [];
    const flush = () => {
      if (run) children.push(...cleanText(schema.text(run, marks)));
      run = '';
    };
    node.forEach((child) => {
      if (!child.isText) {
        flush();
        children.push(...clean(child));
        return;
      }
      const own = child.marks.filter((m) => m.type.name !== 'link');
      if (run && (own.length !== marks.length || own.some((m, i) => !m.eq(marks[i]!)))) flush();
      marks = own;
      run += child.text!;
    });
    flush();
    return [node.type.createAndFill(node.attrs, Fragment.from(children), node.marks) ?? node.type.create(node.attrs)];
  };
  return { body: toMarkdown(clean(doc)[0]!).trim(), used };
}
const words = (schema: Schema, text: string, marks: readonly Mark[]) => (text ? [schema.text(text, marks.filter((m) => m.type.name !== 'link'))] : []);

/** One line of text as Markdown that shows as exactly that text. */
export function plainLine(text: string): string {
  const { schema } = parseMarkdown('').type;
  const line = withoutAddresses(visible(text)).replace(/\s+/g, ' ').trim();
  return line ? toMarkdown(schema.topNodeType.create(null, schema.nodes.paragraph!.create(null, schema.text(line)))).trim() : '';
}

/** `1. [Week 3 slides, page 4](uninote:items/...)`. The names come from the student's own library. */
export const sourceList = (sources: readonly (Place & { label: string })[]): string =>
  sources.map((s, i) => `${i + 1}. [${plainLine(s.label).replace(/\\?([[\]])/g, '\\$1')}](${hrefOf(s)})`).join('\n');
