import { EditorState } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { cx } from '@uninote/ui';
import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { useDb, useFiles } from '../../data';
import { parseMarkdown } from './markdown';
import { inAppPath, pictureLoader } from './pictures';
import './note.css';
import { ItemView, MathView, PictureView } from './views';

/**
 * Shows Markdown from anywhere: a note, a file, or something AI wrote. It goes through the same strict
 * set of nodes as the editor, never through HTML, so there is nothing to sanitise and nothing it can run or fetch.
 */
export function MarkdownView({ body, label, className, onReady }: { body: string; label?: string; className?: string; onReady?: () => void }) {
  const db = useDb();
  const files = useFiles();
  const navigate = useNavigate();
  const place = useRef<HTMLDivElement>(null);
  const ready = useRef(onReady);
  ready.current = onReady;
  const go = useRef(navigate);
  go.current = navigate;
  useEffect(() => {
    const pictures = pictureLoader(db, files);
    const view = new EditorView({ mount: place.current! }, {
      state: EditorState.create({ doc: parseMarkdown(body) }),
      editable: () => false,
      attributes: { class: 'note-text' },
      nodeViews: {
        list_item: (n, v, p) => new ItemView(n, v, p),
        math_inline: (n, v, p) => new MathView(n, v, p),
        math_block: (n, v, p) => new MathView(n, v, p),
        image: (n, v, p) => new PictureView(n, v, p, pictures.load),
      },
      handleDOMEvents: { click: (_, e) => followLink(e, (to) => void go.current(to)) },
    });
    ready.current?.();
    return () => {
      view.destroy();
      pictures.done();
    };
  }, [db, files, body]);
  // Not editable, so it is only named as a region when there is a name for it.
  return <div className={cx(className)} {...(label ? { role: 'region', 'aria-label': label } : {})}><div ref={place} /></div>;
}

/** Links between notes open in the app. The rest open in a new tab, which cannot reach this one. */
export function followLink(e: MouseEvent, go: (to: string) => void): boolean {
  const link = (e.target as Element).closest('a[href]');
  if (!link || e.button !== 0) return false;
  e.preventDefault();
  const href = link.getAttribute('href')!;
  const to = inAppPath(href);
  if (to) go(to);
  else if (/^(https?:|mailto:)/i.test(href)) window.open(href, '_blank', 'noopener,noreferrer');
  return true;
}
