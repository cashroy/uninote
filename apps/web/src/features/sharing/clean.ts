import { dropPrivateLinks, isPrivateLink, readShared, type Shared } from '@uninote/core/share';
import { Fragment, type Mark, type Node } from 'prosemirror-model';
import { parseMarkdown, toMarkdown } from '../notes/markdown';

/** What was left out, for saying so. */
export interface LeftOut {
  pictures: number;
  links: number;
}

const hostOf = (address: string): string | null => {
  try {
    return new URL(/^[a-z][a-z\d+.-]*:/i.test(address) ? address : `https://${address}`).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return null;
  }
};

/** Whether the words of a link look like an address other than where it goes. That is how people are fooled into following one. */
export function isMisleading(words: string, href: string): boolean {
  const looksLike = /^\s*((?:https?:\/\/)?(?:[\w-]+\.)+[a-z]{2,24})(?:[/:?#]\S*)?\s*$/i.exec(words);
  return !!looksLike && hostOf(looksLike[1]!) !== hostOf(href);
}

/**
 * Takes out of Markdown what must not travel: pictures, which are files, links that are private or only work in the maker's
 * library, and email links. Used before sharing, and again on what was opened, which could have been made by anyone.
 */
export function cleanMarkdown(body: string, out: LeftOut): string {
  const dropped = () => void out.links++;
  const text = (node: Node): Node => {
    const words = dropPrivateLinks(node.text!, dropped);
    const marks = node.marks.filter((m: Mark) => {
      if (m.type.name !== 'link') return true;
      const href = String(m.attrs.href);
      if (/^https?:/i.test(href) && !isPrivateLink(href)) return true;
      // The words of an address that was typed out have been counted already.
      if (words === node.text) dropped();
      return false;
    });
    const link = marks.find((m) => m.type.name === 'link');
    const honest = link && isMisleading(words, String(link.attrs.href)) ? String(link.attrs.href) : words;
    return node.type.schema.text(honest, marks);
  };
  const clean = (node: Node): Node | null => {
    if (node.type.name === 'image') {
      out.pictures++;
      return null;
    }
    if (node.isText) return text(node);
    if (node.isLeaf) return node;
    const inside: Node[] = [];
    node.forEach((child) => {
      const kept = clean(child);
      // A line that only held a picture would leave a gap.
      if (kept && !(child.type.name === 'paragraph' && child.childCount && !kept.childCount && node.childCount > 1)) inside.push(kept);
    });
    // Something that has to hold a line of text, such as an item in a list, gets an empty one.
    return node.type.createAndFill(node.attrs, Fragment.fromArray(inside), node.marks) ?? node.type.createAndFill(node.attrs);
  };
  const doc = clean(parseMarkdown(body));
  return doc ? toMarkdown(doc) : '';
}

/** Cleans the text inside a copy, then checks the whole of it. Null when it is not something that can be shared. */
export function cleanCopy(value: unknown, out: LeftOut = { pictures: 0, links: 0 }): Shared | null {
  const copy = readShared(value);
  if (copy?.kind === 'note') return readShared({ ...copy, body: cleanMarkdown(copy.body, out) });
  if (copy?.kind === 'deck') return readShared({ ...copy, cards: copy.cards.map((c) => ({ front: cleanMarkdown(c.front, out), back: cleanMarkdown(c.back, out) })) });
  return copy;
}
