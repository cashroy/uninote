import { locate } from '../search/snippet';

/** The words shown in part of a page, with a way back from a place in the text to a place on the page. */
interface Shown {
  text: string;
  range(start: number, end: number): Range;
}

const BLOCK = 'p,li,td,th,h1,h2,h3,h4,h5,h6,pre,section,figure,blockquote,[data-block]';

function read(root: Element): Shown {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    // KaTeX keeps a second, hidden copy of each formula for screen readers.
    acceptNode: (n) => (n.parentElement?.closest('.katex-mathml, textarea, [data-nofind]') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const nodes: { node: Text; at: number }[] = [];
  let text = '';
  let block: Element | null = null;
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    const own = n.parentElement!.closest(BLOCK);
    if (own !== block && text) text += '\n';
    block = own;
    nodes.push({ node: n, at: text.length });
    text += n.data;
  }
  const place = (at: number): [Text, number] => {
    let [low, high] = [0, nodes.length - 1];
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (nodes[mid]!.at <= at) low = mid;
      else high = mid - 1;
    }
    const { node, at: start } = nodes[low]!;
    return [node, Math.min(at - start, node.length)];
  };
  return {
    text,
    range(start, end) {
      const range = document.createRange();
      range.setStart(...place(start));
      const [last, offset] = place(end - 1);
      range.setEnd(last, Math.min(offset + 1, last.length));
      return range;
    },
  };
}

export function findAll(root: Element, query: string, limit = 1000): Range[] {
  const wanted = query.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!wanted) return [];
  const shown = read(root);
  // Same length as the original, so that places still match up.
  const text = shown.text.replace(/[\s\u00a0]/g, ' ').toLowerCase();
  if (text.length !== shown.text.length) return [];
  const out: Range[] = [];
  for (let at = text.indexOf(wanted); at >= 0 && out.length < limit; at = text.indexOf(wanted, at + wanted.length)) out.push(shown.range(at, at + wanted.length));
  return out;
}

export function findPassage(root: Element, passage: string): Range | undefined {
  const shown = read(root);
  const found = locate(shown.text, passage);
  return found && shown.range(...found);
}

const NAMES = ['uninote-found', 'uninote-now'] as const;

/** Colours text without changing the page. Browsers that cannot do that show the current match as selected. */
export function mark(all: readonly Range[], now: Range | undefined) {
  if (typeof Highlight === 'undefined' || !CSS.highlights) {
    const selection = getSelection();
    selection?.removeAllRanges();
    if (now) selection?.addRange(now);
    return;
  }
  CSS.highlights.set(NAMES[0], new Highlight(...all));
  const current = now ? new Highlight(now) : new Highlight();
  current.priority = 1;
  CSS.highlights.set(NAMES[1], current);
}
export function unmark() {
  if (typeof CSS !== 'undefined' && 'highlights' in CSS) for (const name of NAMES) CSS.highlights.delete(name);
}

/** Brings a match to the upper part of what scrolls. */
export function reveal(range: Range, scroller: Element) {
  // Parts far away are not laid out until they are near, so ask for the element first.
  range.startContainer.parentElement?.scrollIntoView({ block: 'center', inline: 'nearest' });
  requestAnimationFrame(() => {
    const [box, view] = [range.getBoundingClientRect(), scroller.getBoundingClientRect()];
    if (box.top < view.top + 60 || box.bottom > view.bottom - 100) scroller.scrollBy({ top: box.top - view.top - view.height / 3 });
    if (box.left < view.left || box.right > view.right) scroller.scrollBy({ left: box.left - view.left - 40 });
  });
}
