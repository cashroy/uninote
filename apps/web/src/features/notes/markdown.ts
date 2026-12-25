import MarkdownIt from 'markdown-it';
import { defaultMarkdownSerializer, MarkdownParser, MarkdownSerializer, type MarkdownSerializerState } from 'prosemirror-markdown';
import type { Node } from 'prosemirror-model';
import { isSafeLink, schema } from './schema';

type Md = InstanceType<typeof MarkdownIt>;

/** `$x^2$` and `\(x^2\)`. A dollar sign before a space, or a closing one before a digit, is money. */
function mathInline(md: Md) {
  md.inline.ruler.before('escape', 'math', (state, silent) => {
    const { src, pos, posMax } = state;
    let end = -1;
    let open = 1;
    if (src.startsWith('\\(', pos)) {
      open = 2;
      end = src.indexOf('\\)', pos + 2);
    } else if (src[pos] === '$' && src[pos + 1] !== '$' && /\S/.test(src[pos + 1] ?? ' ')) {
      for (let i = pos + 1; i < posMax; i++) {
        if (src[i] === '\\') i++;
        else if (src[i] === '$') {
          if (/\S/.test(src[i - 1]!) && !/\d/.test(src[i + 1] ?? '')) end = i;
          break;
        }
      }
    }
    if (end < 0 || end >= posMax || end === pos + open) return false;
    if (!silent) state.push('math_inline', '', 0).content = src.slice(pos + open, end).trim();
    state.pos = end + open;
    return true;
  });
}

/** `$$` on its own line, or `\[`, until its closing pair. */
function mathBlock(md: Md) {
  md.block.ruler.before('fence', 'math_block', (state, start, last, silent) => {
    const line = (n: number) => state.src.slice(state.bMarks[n]! + state.tShift[n]!, state.eMarks[n]);
    if (state.sCount[start]! - state.blkIndent >= 4) return false;
    const first = line(start).trim();
    const [open, close] = first.startsWith('$$') ? ['$$', '$$'] : first.startsWith('\\[') ? ['\\[', '\\]'] : ['', ''];
    if (!open) return false;
    let next = start;
    let body = '';
    if (first.length >= 4 && first.endsWith(close)) {
      body = first.slice(2, -2);
    } else {
      // Something like `$$x$$ and more` is not a block.
      if (first.slice(2).includes(close)) return false;
      const lines = [first.slice(2)];
      for (next = start + 1; ; next++) {
        if (next >= last) return false;
        const text = line(next);
        if (text.trimEnd().endsWith(close)) {
          lines.push(text.trimEnd().slice(0, -2));
          break;
        }
        lines.push(text);
      }
      body = lines.join('\n');
    }
    if (silent) return true;
    const token = state.push('math_block', '', 0);
    token.content = body.trim();
    token.map = [start, next + 1];
    state.line = next + 1;
    return true;
  }, { alt: ['paragraph', 'blockquote', 'list'] });
}

/** `- [ ] task` */
function checklists(md: Md) {
  md.core.ruler.after('inline', 'checklists', (state) => {
    state.tokens.forEach((item, i) => {
      const inline = state.tokens[i + 2];
      if (item.type !== 'list_item_open' || inline?.type !== 'inline') return;
      const box = /^\[([ xX])\](?:\s+|$)/.exec(inline.content);
      const first = inline.children?.[0];
      if (!box || (first && first.type !== 'text')) return;
      item.meta = { checked: box[1] !== ' ' };
      inline.content = inline.content.slice(box[0].length);
      if (first) first.content = first.content.replace(/^\[[ xX]\]\s*/, '');
    });
  });
}

/** Line breaks inside table cells, which Markdown can only write as `<br>`. No other HTML is read. */
function lineBreaks(md: Md) {
  md.inline.ruler.before('autolink', 'br', (state, silent) => {
    const found = /^<br\s*\/?>/i.exec(state.src.slice(state.pos, state.pos + 8));
    if (!found) return false;
    if (!silent) state.push('hardbreak', 'br', 0);
    state.pos += found[0].length;
    return true;
  });
}

const md = new MarkdownIt('default', { html: false, linkify: true }).use(mathInline).use(mathBlock).use(checklists).use(lineBreaks);
md.linkify.set({ fuzzyLink: false, fuzzyEmail: false });
md.validateLink = isSafeLink;
// Pictures are never fetched, so their addresses only need to be kept. See the image view.
const cell = { getAttrs: (t: { attrGet(name: string): string | number | null }) => ({ align: /text-align:\s*(\w+)/.exec(String(t.attrGet('style') ?? ''))?.[1] ?? null }) };
const tight = (tokens: { type: string; hidden: boolean }[], i: number) => {
  while (++i < tokens.length) if (tokens[i]!.type !== 'list_item_open') return tokens[i]!.hidden;
  return false;
};

const parser = new MarkdownParser(schema, md as never, {
  blockquote: { block: 'blockquote' },
  paragraph: { block: 'paragraph' },
  list_item: { block: 'list_item', getAttrs: (t) => ({ checked: (t.meta as { checked: boolean } | null)?.checked ?? null }) },
  bullet_list: { block: 'bullet_list', getAttrs: (_, tokens, i) => ({ tight: tight(tokens, i) }) },
  ordered_list: { block: 'ordered_list', getAttrs: (t, tokens, i) => ({ order: Number(t.attrGet('start') ?? 1), tight: tight(tokens, i) }) },
  heading: { block: 'heading', getAttrs: (t) => ({ level: Number(t.tag.slice(1)) }) },
  code_block: { block: 'code_block', noCloseToken: true },
  fence: { block: 'code_block', getAttrs: (t) => ({ params: t.info.trim() }), noCloseToken: true },
  hr: { node: 'horizontal_rule' },
  image: { node: 'image', getAttrs: (t) => ({ src: t.attrGet('src'), title: t.attrGet('title') || null, alt: t.children?.map((c) => c.content).join('') || null }) },
  hardbreak: { node: 'hard_break' },
  math_inline: { node: 'math_inline', getAttrs: (t) => ({ tex: t.content }) },
  math_block: { node: 'math_block', getAttrs: (t) => ({ tex: t.content }) },
  table: { block: 'table' },
  thead: { ignore: true },
  tbody: { ignore: true },
  tr: { block: 'table_row' },
  th: { block: 'table_header', ...cell },
  td: { block: 'table_cell', ...cell },
  em: { mark: 'em' },
  strong: { mark: 'strong' },
  s: { mark: 'strike' },
  link: { mark: 'link', getAttrs: (t) => ({ href: t.attrGet('href'), title: t.attrGet('title') || null }) },
  code_inline: { mark: 'code', noCloseToken: true },
});

let inTable = false;
const { nodes, marks } = defaultMarkdownSerializer;

const serializer = new MarkdownSerializer(
  {
    ...nodes,
    code_block(state, node) {
      const longest = Math.max(2, ...(node.textContent.match(/`{3,}/g) ?? []).map((m) => m.length));
      const fence = '`'.repeat(longest + 1);
      state.write(`${fence}${node.attrs.params ?? ''}\n`);
      state.text(node.textContent, false);
      state.write('\n');
      state.write(fence);
      state.closeBlock(node);
    },
    bullet_list: (state, node) => state.renderList(node, '  ', () => '- '),
    list_item(state, node) {
      if (node.attrs.checked !== null) state.write(node.attrs.checked ? '[x] ' : '[ ] ');
      state.renderContent(node);
    },
    text(state, node, parent, index) {
      const { inAutolink, inlineContext } = state as unknown as { inAutolink?: boolean; inlineContext: { text: string; start: boolean } };
      if (inAutolink) {
        state.text(node.text!, false);
        return;
      }
      const lineStart = (inlineContext.start && !inlineContext.text) || (index > 0 && parent.child(index - 1).type === schema.nodes.hard_break);
      const text = lineStart ? node.text!.trimStart() : node.text!;
      // Escaped like the others, a bracket that starts a line would be read as the start of a formula: `\[x\]`.
      // The one that closes it is still escaped, which is enough to keep it from becoming a link or a tick box.
      const safe = state.esc(text, lineStart).replace(/\$/g, '\\$').replace(/^\\\[/, lineStart && !node.marks.length ? '[' : '\\[');
      // The library knows most marks that mean something at the start of a line, but not these.
      state.text(lineStart ? safe.replace(/^(\d+)\)(?=\s|$)/, '$1\\)').replace(/^([=+])/, '\\$1').replace(/^\\\\\+/, '\\+') : safe, false);
    },
    hard_break(state, node, parent, index) {
      if (inTable) {
        state.write('<br>');
        return;
      }
      for (let i = index + 1; i < parent.childCount; i++) {
        if (parent.child(i).type !== node.type) {
          state.write('\\\n');
          return;
        }
      }
    },
    math_inline(state, node, parent, index) {
      const tex = String(node.attrs.tex).replace(/\s+/g, ' ').trim();
      if (!tex) return;
      const next = index + 1 < parent.childCount ? (parent.child(index + 1).text ?? '') : '';
      state.write(/^\d/.test(next) || /(^|[^\\])\$/.test(tex) ? `\\(${tex}\\)` : `$${tex}$`);
    },
    math_block(state, node) {
      state.write('$$\n');
      // A blank line inside would end the formula in most other apps.
      state.text(String(node.attrs.tex).replace(/\n\s*\n/g, '\n'), false);
      state.write('\n$$');
      state.closeBlock(node);
    },
    table(state, node) {
      inTable = true;
      try {
        node.forEach((row, _, r) => {
          if (r) state.write('\n');
          row.forEach((c) => {
            state.write('| ');
            writeCell(state, c);
            state.write(' ');
          });
          state.write('|');
          if (r) return;
          state.write('\n');
          row.forEach((c) => state.write({ left: '| :-- ', center: '| :-: ', right: '| --: ' }[String(c.attrs.align)] ?? '| --- '));
          state.write('|');
        });
      } finally {
        inTable = false;
      }
      state.closeBlock(node);
    },
  },
  { ...marks, strike: { open: '~~', close: '~~', mixable: true, expelEnclosingWhitespace: true } },
  { hardBreakNodeName: 'hard_break' },
);

function writeCell(state: MarkdownSerializerState, node: Node) {
  const inner = state as unknown as { out: string };
  const from = inner.out.length;
  state.renderInline(node);
  // Code and formulas can hold a bar too, and any bar that is not escaped would start a new cell.
  inner.out = inner.out.slice(0, from) + inner.out.slice(from).replace(/\n/g, ' ').replace(/(?<!\\)\|/g, '\\|');
}

export const parseMarkdown = (body: string): Node => {
  const doc = parser.parse(body);
  return doc.childCount ? doc : schema.topNodeType.createAndFill()!;
};

export const toMarkdown = (doc: Node): string => serializer.serialize(doc);
