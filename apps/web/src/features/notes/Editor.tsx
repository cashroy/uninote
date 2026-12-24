import type { Item } from '@uninote/core';
import { cx, useToast } from '@uninote/ui';
import { baseKeymap } from 'prosemirror-commands';
import { dropCursor } from 'prosemirror-dropcursor';
import { gapCursor } from 'prosemirror-gapcursor';
import { history } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { Slice } from 'prosemirror-model';
import { EditorState, Plugin, TextSelection } from 'prosemirror-state';
import { tableEditing } from 'prosemirror-tables';
import { Decoration, DecorationSet, EditorView } from 'prosemirror-view';
import { type RefObject, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useDb, useFiles } from '../../data';
import { type Active, activeAt, commands, KEYS, markdownRules } from './commands';
import { LinkDialog } from './LinkDialog';
import { parseMarkdown, toMarkdown } from './markdown';
import { followLink } from './MarkdownView';
import { itemHref, keepPicture, pictureLoader } from './pictures';
import './note.css';
import { schema } from './schema';
import { Toolbar } from './Toolbar';
import { ItemView, MathView, PictureView } from './views';

export interface EditorHandle {
  /** Replaces everything, keeping the cursor about where it was. */
  replace: (body: string) => void;
  focus: () => void;
}

const hint = (text: string) =>
  new Plugin({
    props: {
      decorations(state) {
        const { doc } = state;
        if (doc.childCount > 1 || doc.firstChild?.type !== schema.nodes.paragraph || doc.firstChild.content.size) return null;
        return DecorationSet.create(doc, [Decoration.node(0, doc.firstChild.nodeSize, { class: 'note-hint', 'data-hint': text })]);
      },
    },
  });

const LOOKS_LIKE_MARKDOWN = /^#{1,6} |^\s*[-*+] |^\s*\d+[.)] |^```|^> |^\$\$|\*\*\S|\]\(|^\|.*\|\s*$|\$\S[^$\n]*\$/m;

/** The one note editor. It works on a document, and hands back Markdown when asked for it. */
export function Editor({ body, label, paperId, compact, onChange, onReady, ref }: {
  /** The starting text. Use `replace` for later changes. */
  body: string;
  label: string;
  /** Where links to other notes are looked for first. */
  paperId: string | null;
  /** Beside a document, where there is less room. */
  compact?: boolean;
  /** `read` gives the Markdown of this moment. */
  onChange: (read: () => string) => void;
  onReady?: () => void;
  ref?: RefObject<EditorHandle | null>;
}) {
  const db = useDb();
  const files = useFiles();
  const navigate = useNavigate();
  const toast = useToast();
  const place = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const [active, setActive] = useState<Active | null>(null);
  const [linking, setLinking] = useState<string | null>(null);
  const openLink = useRef(() => true);
  const pictureAdder = useRef<(list: File[]) => Promise<void>>(async () => undefined);
  // The editor is made once. It reads what changes through this.
  const latest = useRef({ onChange, onReady, navigate, toast, body });
  latest.current = { ...latest.current, onChange, onReady, navigate, toast };

  useEffect(() => {
    const pictures = pictureLoader(db, files);
    const addPictures = async (list: File[], at?: number) => {
      for (const file of list) {
        try {
          const src = await keepPicture(files, file);
          const v = view.current;
          if (!v) return;
          const node = schema.nodes.image.create({ src, alt: file.name.replace(/\.\w+$/, '') });
          v.dispatch((at === undefined ? v.state.tr.replaceSelectionWith(node, false) : v.state.tr.insert(Math.min(at, v.state.doc.content.size), node)).scrollIntoView());
        } catch (error) {
          console.warn(error);
          latest.current.toast({ text: 'The picture could not be saved. The device may be full.' });
        }
      }
    };
    pictureAdder.current = addPictures;
    openLink.current = () => {
      const v = view.current!;
      const { from, $from, empty } = v.state.selection;
      const mark = schema.marks.link.isInSet($from.marks()) ?? (empty ? undefined : schema.marks.link.isInSet(v.state.doc.nodeAt(from)?.marks ?? []));
      setLinking(String(mark?.attrs.href ?? ''));
      return true;
    };
    const state = EditorState.create({
      doc: parseMarkdown(latest.current.body),
      plugins: [
        markdownRules, keymap({ ...KEYS, 'Mod-k': () => openLink.current(), Escape: (_, __, v) => (v?.dom.blur(), true) }), keymap(baseKeymap), history(), dropCursor({ class: 'note-drop', color: false }), gapCursor(), tableEditing(),
        hint('Start writing. Type # for a heading, - for a list, or $ for maths.'),
      ],
    });
    const v = new EditorView({ mount: place.current! }, {
      state,
      attributes: { class: 'note-text', role: 'textbox', 'aria-multiline': 'true', 'aria-label': label, spellcheck: 'true' },
      nodeViews: {
        list_item: (n, w, p) => new ItemView(n, w, p),
        math_inline: (n, w, p) => new MathView(n, w, p),
        math_block: (n, w, p) => new MathView(n, w, p),
        image: (n, w, p) => new PictureView(n, w, p, pictures.load),
      },
      scrollMargin: { top: 90, bottom: 90, left: 0, right: 0 },
      scrollThreshold: { top: 70, bottom: 70, left: 0, right: 0 },
      dispatchTransaction(tr) {
        const next = v.state.apply(tr);
        v.updateState(next);
        setActive(activeAt(next));
        if (tr.docChanged && !tr.getMeta('replace')) {
          latest.current.onChange(() => toMarkdown(next.doc));
          const { $from, empty } = next.selection;
          // Two square brackets ask for another note, as in other note apps.
          if (empty && tr.steps.length === 1 && !$from.parent.type.spec.code && $from.parent.textBetween(Math.max(0, $from.parentOffset - 2), $from.parentOffset, '', ' ') === '[[') {
            v.dispatch(next.tr.delete($from.pos - 2, $from.pos));
            setLinking('');
          }
        }
      },
      handleDOMEvents: {
        click: (w, e) => (w.state.selection.empty ? followLink(e, (to) => void latest.current.navigate(to)) : false),
        focus: (w) => {
          setActive(activeAt(w.state));
          return false;
        },
      },
      handlePaste(_, e) {
        const list = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
        // A spreadsheet or web page puts a picture beside the text. The text is meant.
        if (!list.length || e.clipboardData?.types.includes('text/plain')) return false;
        void addPictures(list);
        return true;
      },
      handleDrop(w, e) {
        const list = [...(e.dataTransfer?.files ?? [])];
        const some = list.filter((f) => f.type.startsWith('image/'));
        // Anything else is left for the app, which adds it to the paper.
        if (!some.length || some.length < list.length) return false;
        void addPictures(some, w.posAtCoords({ left: e.clientX, top: e.clientY })?.pos);
        return true;
      },
      clipboardTextParser: (text, $context, plain) => {
        if (plain || $context.parent.type.spec.code || !LOOKS_LIKE_MARKDOWN.test(text)) return null as unknown as Slice;
        return Slice.maxOpen(parseMarkdown(text).content);
      },
      clipboardTextSerializer: (slice) => {
        try {
          return toMarkdown(schema.topNodeType.create(null, slice.content));
        } catch {
          // Part of a line, or some table cells.
          return slice.content.textBetween(0, slice.content.size, '\n');
        }
      },
    });
    view.current = v;
    setActive(activeAt(v.state));
    latest.current.onReady?.();
    return () => {
      view.current = null;
      v.destroy();
      pictures.done();
    };
  }, [db, files, label]);

  useImperativeHandle(ref, () => ({
    replace(next) {
      const v = view.current;
      latest.current.body = next;
      if (!v) return;
      const at = v.state.selection.from;
      const tr = v.state.tr.replaceWith(0, v.state.doc.content.size, parseMarkdown(next).content).setMeta('replace', true).setMeta('addToHistory', false);
      v.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(at, tr.doc.content.size)))));
    },
    focus: () => view.current?.focus(),
  }), []);

  const run = (command: (typeof commands)['bold']) => {
    const v = view.current;
    if (!v) return;
    command(v.state, v.dispatch, v);
    // A new formula takes focus itself.
    if (command !== commands.mathInline && command !== commands.mathBlock) v.focus();
  };
  const link = (target: { href: string; text: string } | null) => {
    const v = view.current!;
    const { from, to, empty, $from } = v.state.selection;
    const tr = v.state.tr;
    const type = schema.marks.link;
    // With the cursor inside a link, all of it changes.
    let [start, end] = [from, to];
    if (empty && type.isInSet($from.marks())) {
      const mark = type.isInSet($from.marks())!;
      $from.parent.forEach((n, offset) => {
        const at = $from.start() + offset;
        if (mark.isInSet(n.marks) && at <= from && at + n.nodeSize >= from) [start, end] = [at, at + n.nodeSize];
      });
    }
    if (!target) tr.removeMark(start, end, type);
    else if (start === end) tr.replaceSelectionWith(schema.text(target.text, [type.create({ href: target.href })]), false).insertText(' ');
    else tr.removeMark(start, end, type).addMark(start, end, type.create({ href: target.href }));
    v.dispatch(tr);
    setLinking(null);
    v.focus();
  };

  return (
    <div className={cx('note', compact && 'note-compact')}>
      <Toolbar
        active={active} onRun={run} onLink={() => openLink.current()}
        onPicture={(list) => void pictureAdder.current(list).then(() => view.current?.focus())}
      />
      <div ref={place} />
      {linking !== null && (
        <LinkDialog
          paperId={paperId} href={linking} onClose={() => {
            setLinking(null);
            view.current?.focus();
          }}
          onUrl={(href) => link({ href, text: href })} onItem={(item: Item) => link({ href: itemHref(item.id), text: item.title })}
          {...(linking ? { onRemove: () => link(null) } : {})}
        />
      )}
    </div>
  );
}
