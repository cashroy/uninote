import {
  cx, type Icon, IconBold, IconChecklist, IconCode, IconDelete, IconImage, IconIndent, IconItalic, IconLink, IconList, IconMath, IconNumbered, IconOutdent,
  IconQuote, IconRedo, IconStrike, IconTable, IconUndo,
} from '@uninote/ui';
import type { Command } from 'prosemirror-state';
import { type ReactNode, useEffect, useRef } from 'react';
import { type Active, commands } from './commands';

/**
 * Along the top on a computer. On a phone it sits on the on-screen keyboard while writing, scrolls
 * sideways, and leaves when the keyboard does. Its buttons never take focus, or the keyboard would close.
 */
export function Toolbar({ active, onRun, onLink, onPicture }: {
  active: Active | null;
  onRun: (command: Command) => void;
  onLink: () => void;
  onPicture: (files: File[]) => void;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    // iPhone slides the page under the keyboard without telling the layout.
    const update = () => bar.current?.style.setProperty('--keyboard', `${Math.max(0, innerHeight - view.height - view.offsetTop)}px`);
    update();
    view.addEventListener('resize', update);
    view.addEventListener('scroll', update);
    return () => {
      view.removeEventListener('resize', update);
      view.removeEventListener('scroll', update);
    };
  }, []);

  const button = (label: string, content: Icon | string, command: Command | { press: () => void }, on?: boolean, disabled?: boolean) => {
    const Drawn = content;
    return (
      <button
        key={label} type="button" title={label} aria-label={label} tabIndex={-1} className={cx('note-tool', on && 'on')} disabled={disabled}
        {...(on === undefined ? {} : { 'aria-pressed': on })}
        onClick={() => (typeof command === 'function' ? onRun(command) : command.press())}
      >
        {typeof Drawn === 'string' ? Drawn : <Drawn />}
      </button>
    );
  };
  const line = (key: string): ReactNode => <span key={key} className="note-tools-line" />;
  const a = active;
  const c = commands;
  /** One stop for the Tab key, then arrow keys, as toolbars do. */
  const onKeyDown = (e: React.KeyboardEvent) => {
    const all = [...bar.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: all.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    all[(to + all.length) % all.length]?.focus();
  };
  return (
    <div
      ref={bar} role="toolbar" aria-label="Formatting" className="note-tools" tabIndex={0} onKeyDown={onKeyDown}
      onFocus={(e) => e.target === e.currentTarget && e.currentTarget.matches(':focus-visible') && e.currentTarget.querySelector('button')?.focus()}
      onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()}
    >
      <div>
        {a?.table && [
          button('Row, add', 'Row', c.rowAfter), button('Column, add', 'Column', c.columnAfter), button('− Row, delete', '− Row', c.deleteRow),
          button('− Column, delete', '− Column', c.deleteColumn), button('Delete table', IconDelete, c.deleteTable), line('t'),
        ]}
        {button('H1, large heading', 'H1', c.heading(1), a?.heading === 1)}
        {button('H2, heading', 'H2', c.heading(2), a?.heading === 2)}
        {button('H3, small heading', 'H3', c.heading(3), a?.heading === 3)}
        {line('1')}
        {button('Bold', IconBold, c.bold, !!a?.bold)}
        {button('Italic', IconItalic, c.italic, !!a?.italic)}
        {button('Strikethrough', IconStrike, c.strike, !!a?.strike)}
        {button('Link', IconLink, { press: onLink }, !!a?.link)}
        {line('2')}
        {button('Bullets', IconList, c.bullets, !!a?.bullets)}
        {button('Numbers', IconNumbered, c.numbers, !!a?.numbers)}
        {button('Checklist', IconChecklist, c.checks, !!a?.checks)}
        {a?.list && [button('Indent', IconIndent, c.indent), button('Outdent', IconOutdent, c.outdent)]}
        {line('3')}
        {button('Maths', IconMath, c.mathInline)}
        {button('Maths on its own line', '∑=', c.mathBlock)}
        {button('Picture', IconImage, { press: () => picker.current?.click() })}
        {!a?.table && button('Table', IconTable, c.insertTable)}
        {button('Quote', IconQuote, c.toggleQuote, !!a?.quote)}
        {button('Code', IconCode, c.codeBlock, !!a?.codeBlock)}
        {line('4')}
        {button('Undo', IconUndo, c.undo, undefined, !a?.undo)}
        {button('Redo', IconRedo, c.redo, undefined, !a?.redo)}
      </div>
      <input
        ref={picker} type="file" accept="image/*" multiple hidden aria-label="Pictures to add"
        onChange={(e) => {
          onPicture([...(e.target.files ?? [])]);
          e.target.value = '';
        }}
      />
    </div>
  );
}
