import { Schema } from 'prosemirror-model';
import { tableNodes } from 'prosemirror-tables';

const SAFE = /^(https?:|mailto:|uninote:)/i;
/** Only addresses that cannot run anything. The rest become plain text. */
export const isSafeLink = (href: string) => SAFE.test(href.trim());

const list = (tag: 'ul' | 'ol') => ({
  content: 'list_item+',
  group: 'block',
  parseDOM: [{ tag }],
});

const tables = tableNodes({
  tableGroup: 'block',
  cellContent: 'inline*',
  cellAttributes: {
    align: {
      default: null,
      getFromDOM: (dom) => dom.style.textAlign || null,
      setDOMAttr: (value, attrs) => {
        if (value) attrs.style = `text-align: ${String(value)}`;
      },
    },
  },
});

/** What a note can hold. Everything here can be written as Markdown and read back the same. */
export const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { content: 'inline*', group: 'block', parseDOM: [{ tag: 'p' }], toDOM: () => ['p', 0] },
    heading: {
      attrs: { level: { default: 1 } },
      content: 'inline*',
      group: 'block',
      defining: true,
      parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({ tag: `h${level}`, attrs: { level } })),
      // One lower than written, because the page already has a main heading.
      toDOM: (n) => [`h${Math.min(6, Number(n.attrs.level) + 1)}`, { 'data-level': n.attrs.level }, 0],
    },
    blockquote: { content: 'block+', group: 'block', defining: true, parseDOM: [{ tag: 'blockquote' }], toDOM: () => ['blockquote', 0] },
    code_block: {
      attrs: { params: { default: '' } },
      content: 'text*',
      marks: '',
      group: 'block',
      code: true,
      defining: true,
      parseDOM: [{ tag: 'pre', preserveWhitespace: 'full' as const }],
      toDOM: (n) => ['pre', n.attrs.params ? { 'data-language': n.attrs.params } : {}, ['code', 0]],
    },
    horizontal_rule: { group: 'block', parseDOM: [{ tag: 'hr' }], toDOM: () => ['hr'] },
    bullet_list: { ...list('ul'), attrs: { tight: { default: true } }, toDOM: () => ['ul', 0] },
    ordered_list: {
      ...list('ol'),
      attrs: { order: { default: 1 }, tight: { default: true } },
      parseDOM: [{ tag: 'ol', getAttrs: (dom) => ({ order: Number((dom as HTMLElement).getAttribute('start') ?? 1) || 1 }) }],
      toDOM: (n) => ['ol', n.attrs.order === 1 ? {} : { start: n.attrs.order }, 0],
    },
    list_item: {
      /** Null for a plain item, otherwise whether its box is ticked. */
      attrs: { checked: { default: null } },
      content: 'block+',
      defining: true,
      parseDOM: [{
        tag: 'li',
        getAttrs: (dom) => {
          const box = (dom as HTMLElement).querySelector<HTMLInputElement>(':scope > input[type=checkbox], :scope > label > input[type=checkbox], :scope > p > input[type=checkbox]');
          const kept = (dom as HTMLElement).dataset.checked;
          return { checked: kept ? kept === 'true' : box ? box.checked || box.hasAttribute('checked') : null };
        },
      }],
      toDOM: (n) => ['li', n.attrs.checked === null ? {} : { 'data-checked': String(n.attrs.checked) }, 0],
    },
    ...tables,
    math_block: {
      attrs: { tex: { default: '' } },
      group: 'block',
      atom: true,
      parseDOM: [{ tag: 'div[data-math]', getAttrs: (dom) => ({ tex: (dom as HTMLElement).dataset.math }) }],
      toDOM: (n) => ['div', { 'data-math': n.attrs.tex }, `$$${n.attrs.tex}$$`],
    },
    text: { group: 'inline' },
    math_inline: {
      attrs: { tex: { default: '' } },
      group: 'inline',
      inline: true,
      atom: true,
      parseDOM: [{ tag: 'span[data-math]', getAttrs: (dom) => ({ tex: (dom as HTMLElement).dataset.math }) }],
      toDOM: (n) => ['span', { 'data-math': n.attrs.tex }, `$${n.attrs.tex}$`],
    },
    image: {
      attrs: { src: {}, alt: { default: null }, title: { default: null } },
      inline: true,
      group: 'inline',
      draggable: true,
      parseDOM: [{
        tag: 'img[src]',
        getAttrs: (dom) => {
          const el = dom as HTMLElement;
          return { src: el.dataset.src ?? el.getAttribute('src'), alt: el.getAttribute('alt'), title: el.getAttribute('title') };
        },
      }],
      // Never the real address: putting it in the page would fetch it.
      toDOM: (n) => ['img', { 'data-src': n.attrs.src, src: 'data:,', alt: n.attrs.alt ?? '' }],
    },
    hard_break: { inline: true, group: 'inline', selectable: false, parseDOM: [{ tag: 'br' }], toDOM: () => ['br'] },
  },
  marks: {
    em: { parseDOM: [{ tag: 'i' }, { tag: 'em' }, { style: 'font-style=italic' }], toDOM: () => ['em', 0] },
    strong: {
      parseDOM: [{ tag: 'strong' }, { tag: 'b', getAttrs: (d) => (d as HTMLElement).style.fontWeight !== 'normal' && null }, { style: 'font-weight', getAttrs: (v) => /^(bold(er)?|[6-9]\d\d)$/.test(String(v)) && null }],
      toDOM: () => ['strong', 0],
    },
    strike: { parseDOM: [{ tag: 's' }, { tag: 'del' }, { tag: 'strike' }], toDOM: () => ['s', 0] },
    link: {
      attrs: { href: {}, title: { default: null } },
      inclusive: false,
      parseDOM: [{
        tag: 'a[href]',
        getAttrs: (dom) => {
          const href = (dom as HTMLElement).getAttribute('href') ?? '';
          return isSafeLink(href) ? { href, title: (dom as HTMLElement).getAttribute('title') } : false;
        },
      }],
      toDOM: (m) => ['a', { href: m.attrs.href, title: m.attrs.title, rel: 'noopener noreferrer', target: '_blank' }, 0],
    },
    code: { code: true, parseDOM: [{ tag: 'code' }], toDOM: () => ['code', 0] },
  },
});
