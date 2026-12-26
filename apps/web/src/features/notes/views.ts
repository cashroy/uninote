import type Katex from 'katex';
import { NodeSelection, TextSelection } from 'prosemirror-state';
import type { Node } from 'prosemirror-model';
import type { EditorView, NodeView } from 'prosemirror-view';

/** Loads KaTeX the first time a formula is on screen. */
let katex: Promise<typeof Katex> | undefined;
const loadKatex = () => (katex ??= Promise.all([import('katex'), import('katex/dist/katex.min.css')]).then(([k]) => k.default));

/** Draws LaTeX. Commands that could link out or run anything are off, and a mistake is shown as typed. */
export async function drawMath(into: HTMLElement, tex: string, displayMode: boolean) {
  try {
    const k = await loadKatex();
    k.render(tex, into, { displayMode, throwOnError: true, trust: false, maxExpand: 500, maxSize: 20, strict: 'ignore' });
    into.classList.remove('math-error');
  } catch (error) {
    into.textContent = tex;
    into.classList.add('math-error');
    into.title = String((error as Error)?.message ?? '').replace(/^KaTeX parse error: /, '');
  }
}

/** A formula. Selecting it opens a box to edit the LaTeX, with the result updating beside it. */
export class MathView implements NodeView {
  dom: HTMLElement;
  private readonly shown: HTMLElement;
  private box: HTMLTextAreaElement | null = null;
  private node: Node;
  private readonly view: EditorView;
  private readonly getPos: () => number | undefined;

  constructor(node: Node, view: EditorView, getPos: () => number | undefined) {
    this.node = node;
    this.view = view;
    this.getPos = getPos;
    const inline = node.isInline;
    this.dom = document.createElement(inline ? 'span' : 'div');
    this.dom.className = inline ? 'math math-inline' : 'math math-block';
    this.shown = this.dom.appendChild(document.createElement(inline ? 'span' : 'div'));
    this.draw();
  }
  private get tex() {
    return String(this.node.attrs.tex);
  }
  private draw(tex = this.tex) {
    this.dom.classList.toggle('math-empty', !tex);
    if (tex) void drawMath(this.shown, tex, !this.node.isInline);
    else this.shown.textContent = 'Formula';
  }
  update(node: Node) {
    if (node.type !== this.node.type) return false;
    const changed = node.attrs.tex !== this.node.attrs.tex;
    this.node = node;
    if (changed) this.draw();
    return true;
  }
  selectNode() {
    this.dom.classList.add('selected');
    if (this.view.editable) this.open();
  }
  deselectNode() {
    this.dom.classList.remove('selected');
    this.close(false);
  }
  private open() {
    if (this.box) return;
    const box = document.createElement('textarea');
    this.box = box;
    box.value = this.tex;
    box.rows = this.node.isInline ? 1 : Math.min(8, this.tex.split('\n').length + 1);
    box.className = 'math-box';
    box.setAttribute('aria-label', 'Formula in LaTeX');
    box.placeholder = 'x^2 + \\frac{1}{2}';
    box.spellcheck = false;
    box.autocapitalize = 'off';
    box.addEventListener('input', () => {
      this.draw(box.value.trim());
      this.save(box.value.trim());
    });
    box.addEventListener('keydown', (e) => {
      const [atStart, atEnd] = [box.selectionEnd === 0, box.selectionStart === box.value.length];
      if (e.key === 'Escape' || (e.key === 'Enter' && (this.node.isInline || e.ctrlKey || e.metaKey))) this.leave(1);
      else if (atEnd && (e.key === 'ArrowRight' || e.key === 'ArrowDown') && !e.shiftKey) this.leave(1);
      else if (atStart && (e.key === 'ArrowLeft' || e.key === 'ArrowUp') && !e.shiftKey) this.leave(-1);
      else if (e.key === 'Backspace' && !box.value) this.remove();
      else return;
      e.preventDefault();
    });
    box.addEventListener('blur', () => this.close(true));
    this.dom.append(box);
    // After the editor has finished moving its own selection.
    setTimeout(() => box.isConnected && box.focus());
  }
  private save(tex: string) {
    const pos = this.getPos();
    if (pos === undefined || tex === this.tex) return;
    this.view.dispatch(this.view.state.tr.setNodeAttribute(pos, 'tex', tex));
  }
  private close(dropEmpty: boolean) {
    const { box } = this;
    if (!box) return;
    this.box = null;
    box.remove();
    if (dropEmpty && !this.tex) this.remove();
  }
  private remove() {
    const pos = this.getPos();
    if (pos === undefined) return;
    this.view.dispatch(this.view.state.tr.delete(pos, pos + this.node.nodeSize));
    this.view.focus();
  }
  private leave(side: 1 | -1) {
    const pos = this.getPos();
    if (pos === undefined) return;
    if (!this.tex) {
      this.remove();
      return;
    }
    const { tr, schema } = this.view.state;
    const at = side > 0 ? pos + this.node.nodeSize : pos;
    if (!this.node.isInline && side > 0 && !tr.doc.resolve(at).nodeAfter) tr.insert(at, schema.nodes.paragraph!.create());
    this.view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(at), side)).scrollIntoView());
    this.view.focus();
  }
  stopEvent(e: Event) {
    return e.target === this.box;
  }
  ignoreMutation() {
    return true;
  }
}

/** A list item, with a box to tick when it is part of a checklist. */
export class ItemView implements NodeView {
  dom = document.createElement('li');
  contentDOM = document.createElement('div');
  private readonly box: HTMLInputElement | null = null;
  constructor(node: Node, view: EditorView, getPos: () => number | undefined) {
    if (node.attrs.checked !== null) {
      this.dom.className = 'check';
      const label = this.dom.appendChild(document.createElement('label'));
      label.contentEditable = 'false';
      this.box = label.appendChild(document.createElement('input'));
      this.box.type = 'checkbox';
      this.box.disabled = !view.editable;
      this.box.addEventListener('change', () => {
        const pos = getPos();
        if (pos !== undefined) view.dispatch(view.state.tr.setNodeAttribute(pos, 'checked', this.box!.checked));
      });
    }
    this.dom.append(this.contentDOM);
    this.update(node);
  }
  update(node: Node) {
    if (node.type.name !== 'list_item' || (node.attrs.checked !== null) !== !!this.box) return false;
    if (this.box) {
      this.box.checked = !!node.attrs.checked;
      this.box.setAttribute('aria-label', node.firstChild?.textContent || 'Task');
      this.dom.dataset.checked = String(node.attrs.checked);
    }
    return true;
  }
  stopEvent(e: Event) {
    return !!this.box && (e.target as HTMLElement).closest('label') === this.box.parentElement;
  }
  ignoreMutation(m: { target: globalThis.Node; type: string }) {
    return m.type !== 'selection' && !this.contentDOM.contains(m.target);
  }
}

export type LoadPicture = (src: string) => Promise<string | null>;

/** A picture kept in the library. Pictures on the web are named, not fetched. */
export class PictureView implements NodeView {
  dom = document.createElement('span');
  private gone = false;
  constructor(node: Node, view: EditorView, getPos: () => number | undefined, load: LoadPicture) {
    const alt = String(node.attrs.alt ?? '');
    this.dom.className = 'picture';
    const say = (text: string) => {
      this.dom.classList.add('picture-missing');
      this.dom.textContent = text;
    };
    void load(String(node.attrs.src)).then((url) => {
      if (this.gone) return;
      if (!url) return say(/^https?:/.test(String(node.attrs.src)) ? `Picture on the web, not loaded${alt && `: ${alt}`}` : `Picture not on this device${alt && `: ${alt}`}`);
      const img = document.createElement('img');
      img.alt = alt;
      img.onerror = () => say(`This picture cannot be shown${alt && `: ${alt}`}`);
      img.src = url;
      this.dom.replaceChildren(img);
    });
    this.dom.addEventListener('click', () => {
      const pos = getPos();
      if (pos !== undefined && view.editable) view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)));
    });
  }
  selectNode() {
    this.dom.classList.add('selected');
  }
  deselectNode() {
    this.dom.classList.remove('selected');
  }
  destroy() {
    this.gone = true;
  }
  ignoreMutation() {
    return true;
  }
}
