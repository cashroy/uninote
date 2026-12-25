import type { InkPage, Item, Notebook } from '@uninote/core';
import { type Board, bounds, type Element as InkElement, type HandOptions, type LinkBox, type NewElement, type Stroke, type ToolState, unionAll } from '@uninote/ink';
import {
  Button, cx, Dialog, EmptyState, IconAdd, IconAdjust, IconAlert, IconBeside, IconDownload, IconEdit, IconFit, IconHand, IconImage, IconKeyboard, IconLayers,
  IconLink, IconRecording, IconStudy, IconType, IconPages, IconPaste, IconPointer, IconRedo, IconRuler, IconSlides, IconZoomIn, IconZoomOut, IconButton, IconLess, Kbd, type MenuItem, TextField, useToast,
} from '@uninote/ui';
import { type ChangeEvent, Fragment, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useLocation, useNavigate } from 'react-router';
import { paths } from '../../app/paths';
import { useDb, useFiles, useLive } from '../../data';
import { autoRead } from './autoRead';
import { recordingNow } from '../recorder/now';
import { Beside } from './Beside';
import { copied, copyElements } from './clipboard';
import { pageIdOf, placeName, useDocument } from './document';
import { ExportDialog } from './ExportDialog';
import styles from './ink.module.css';
import { type SelectionAction, writingIn } from './joins';
import { Layers, LAYER_NAMES, type LayerState } from './Layers';
import { Marks, useFound } from './Marks';
import { addPage } from './notebooks';
import { AddPage, PagesPanel } from './PagesPanel';
import { PickItem } from './PickItem';
import { type PictureBox, preparePicture } from './pictures';
import { type BarSide, type Prefs, usePrefs, WithPrefs } from './prefs';
import { Presenter } from './Presenter';
import { Ruler } from './Ruler';
import { nudge, SelectionBox } from './Selection';
import type { Wanted } from './Listen';
import { BoardStore, useBoard } from './store';
import { Surface } from './Surface';
import { TextEditor, type Typing } from './TextEditor';
import { Toolbar, type ToolId } from './Toolbar';
import { ToolOptions } from './ToolOptions';
import { useNotebook } from './useNotebook';
import { WritingSettings } from './WritingSettings';
import { ZoomBox, ZoomMark, type ZoomSpot } from './ZoomBox';

// Only for reading handwriting, and they bring the note and AI code along.
const ReadInk = lazy(() => import('./ReadInk').then((m) => ({ default: m.ReadInk })));
const TapeDialog = lazy(() => import('./TapeDialog'));
const Listen = lazy(() => import('./Listen'));
const ConvertInk = lazy(() => import('./ReadInk').then((m) => ({ default: m.ConvertInk })));

/** Where keys and pasting belong to what is being typed. `data-typed` is a typed note beside the page. */
const TYPING = 'input, textarea, select, [contenteditable="true"], [data-typed]';

export default function NotebookPage({ item }: { item: Item }) {
  const found = useNotebook(item);
  if (found === undefined) return null;
  if (!found?.pages.length) {
    return (
      <EmptyState icon={IconAlert} title="These pages are not on this device yet" action={<BackButton item={item} />}>
        They open by themselves once they arrive.
      </EmptyState>
    );
  }
  return <WithPrefs><Editor item={item} {...found} /></WithPrefs>;
}

function useBack(item: Item) {
  const navigate = useNavigate();
  return useCallback(() => {
    // Back to wherever this was opened from, or to its paper when it was opened by its address.
    if (((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0) void navigate(-1);
    else void navigate(paths.paper(item.paperId), { replace: true });
  }, [navigate, item.paperId]);
}
function BackButton({ item }: { item: Item }) {
  return <Button onClick={useBack(item)}>Go back</Button>;
}

type Open = 'options' | 'layers' | null;
type Ask = 'link' | 'settings' | 'export' | 'keys' | 'title' | 'page' | 'read' | null;

function toolState(tool: ToolId, p: Prefs): ToolState {
  switch (tool) {
    case 'marker': return { kind: 'write', style: p.marker };
    case 'erase': return { kind: 'erase', ...p.eraser };
    case 'tape': return { kind: 'tape', ...p.tape };
    case 'lasso': case 'text': case 'laser': case 'pan': return { kind: tool };
    default: return { kind: 'write', style: p.pens[Number(tool.slice(3)) as 0 | 1 | 2] };
  }
}

/** The toolbar goes along the top or bottom when the window is too narrow or short for a side. */
function useBarSide(side: BarSide): BarSide {
  const query = '(max-width: 599px), (max-height: 599px)';
  const [small, setSmall] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query);
    const on = () => setSmall(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return small && side !== 'bottom' ? 'top' : side;
}

/** `onRead` goes back to reading the document that is being written on, at a page of it. */
export function Editor({ item, notebook, pages, onRead }: { item: Item; notebook: Notebook; pages: InkPage[]; onRead?: (page?: number) => void }) {
  const db = useDb();
  const files = useFiles();
  const toast = useToast();
  const navigate = useNavigate();
  const { search } = useLocation();
  const [prefs, setPrefs] = usePrefs();
  const side = useBarSide(prefs.bar);
  const leave = useBack(item);
  const doc = useDocument();
  const paper = useLive((d) => d.papers.get(item.paperId), [item.paperId]);
  const [store] = useState(() => new BoardStore());
  const [tool, setTool] = useState<ToolId>('pen0');
  const [open, setOpen] = useState<Open>(null);
  const [ask, setAsk] = useState<Ask>(null);
  const [layers, setLayers] = useState<LayerState>({ active: 0, hidden: [false, false], locked: [false, false] });
  const [showPages, setShowPages] = useState(false);
  const [beside, setBeside] = useState<{ id: string | null } | null>(null);
  const [zoomBox, setZoomBox] = useState(false);
  const [zoomAt, setZoomAt] = useState<ZoomSpot | null>(null);
  const [presenting, setPresenting] = useState(false);
  const [laser, setLaser] = useState(true);
  const [typing, setTyping] = useState<Typing | null>(null);
  const [saved, setSaved] = useState(true);
  const [pictures, setPictures] = useState<PictureBox | null>(null);
  const [unreadable, setUnreadable] = useState(false);
  const [convert, setConvert] = useState<{ page: InkPage; strokes: Stroke[] } | null>(null);
  /** What to make cards from: some strips on one page, or whatever the student picks. */
  const [taping, setTaping] = useState<{ pageId: string; ids: ReadonlySet<string> } | 'all' | null>(null);
  const [listening, setListening] = useState<Wanted | null>(null);
  /** The tool to go back to after listening. */
  const before = useRef<ToolId>('pen0');
  const picker = useRef<HTMLInputElement>(null);
  const endless = notebook.layout === 'endless';
  const back = () => {
    if (!onRead) return leave();
    const at = store.board?.current ?? 0;
    // Saved first, so that it is there to be shown.
    void (store.board?.flush() ?? Promise.resolve()).then(() => onRead(pages.slice(0, at + 1).findLast((p) => p.docPage)?.docPage ?? undefined));
  };

  const hand = useMemo((): HandOptions => ({
    tool: presenting ? { kind: laser ? 'laser' : 'pan' } : toolState(tool, prefs),
    layer: layers.active, hidden: layers.hidden, locked: layers.locked, hold: prefs.hold, scratch: prefs.scratch, ahead: prefs.ahead,
  }), [tool, prefs, layers, presenting, laser]);

  const choose = useCallback((next: ToolId) => {
    setTool(next);
    setOpen((o) => (o === 'options' ? 'options' : null));
  }, []);

  // ---- where it opens ----
  const count = pages.length;
  const ready = useBoard(store, (b) => b.scale > 0, false);
  const placed = useRef(false);
  useEffect(() => {
    if (!ready || placed.current) return;
    placed.current = true;
    const query = new URLSearchParams(search);
    const asked = Number(query.get('page'));
    // A page by its id, wherever it is now. Otherwise by its number, which in a document is the document's own.
    const at = pages.findIndex((p) => p.id === query.get('at'));
    if (at >= 0) return store.board?.goTo(at);
    if (asked) return store.board?.goTo(doc ? pages.findIndex((p) => p.docPage === asked) : asked - 1);
    if (doc) return;
    void db.local.get<number>('ink', `page:${notebook.id}`).then((at) => at && store.board?.goTo(at));
  }, [ready, search, db, notebook.id, store, pages, doc]);
  // Words that were searched for are picked out where they are.
  const { sought, passage } = useMemo(() => {
    const query = new URLSearchParams(search);
    const [at, n] = [query.get('at'), Number(query.get('page')) || 1];
    return { sought: at ?? (doc ? pageIdOf(doc.itemId, n) : pages[n - 1]?.id), passage: query.get('text') };
    // Where it was when it opened, whatever moves since.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, doc]);
  const soughtAt = pages.findIndex((p) => p.id === sought);
  const marks = useFound(pages[soughtAt], passage);
  useEffect(() => {
    if (ready && marks[0] && !pages[soughtAt]?.turned) store.board?.goTo(soughtAt, Math.max(0, marks[0].y - 120));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, marks, store]);

  const pagesNow = useRef(pages);
  pagesNow.current = pages;
  useEffect(() => (prefs.autoRead ? autoRead(db, files, store, () => pagesNow.current) : undefined), [prefs.autoRead, db, files, store]);
  const goTo = useCallback((i: number) => store.board?.goTo(i), [store]);
  // A page that was just added is shown once it has arrived, however long this device takes over it.
  const [added, setAdded] = useState<string | null>(null);
  useEffect(() => {
    const at = added ? pages.findIndex((p) => p.id === added) : -1;
    if (at < 0) return;
    store.board?.goTo(at);
    setAdded(null);
  }, [added, pages, store]);

  // ---- things put on the page ----
  const place = useCallback(async (file: Blob) => {
    const board = store.board;
    const at = board?.middle();
    if (!board || !at || !pictures) return;
    try {
      const { blob, width, height } = await preparePicture(file);
      const { file: record } = await files.add(blob, `Picture on a page.${blob.type === 'image/png' ? 'png' : 'jpg'}`);
      const page = pages.find((p) => p.id === at.pageId)!;
      const k = Math.min((page.width * 0.6) / width, 360 / height, 1);
      const [w, h] = [width * k, height * k];
      const x = Math.max(0, Math.min(page.width - w, at.x - w / 2));
      const made = board.change(at.pageId, [{ kind: 'image', layer: layers.active, at: Date.now(), file: record.id, x, y: Math.max(0, at.y - h / 2), width: w, height: h }]);
      await pictures.get(record.id);
      setTool('lasso');
      // After the tool has changed, which puts down whatever was held.
      requestAnimationFrame(() => board.select({ pageId: at.pageId, ids: made.map((e) => e.id) }));
    } catch (error) {
      console.warn('A picture could not be added.', error);
      toast({ text: 'That picture could not be added. Try a JPEG or PNG' });
    }
  }, [store, pictures, files, pages, layers.active, toast]);
  const picked = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void place(file);
  };
  const paste = useCallback(() => {
    if (!copied().length) return toast({ text: 'Copy something from a page first' });
    setTool('lasso');
    requestAnimationFrame(() => store.board?.paste(copied().map((e): NewElement => ({ ...e, layer: layers.active }))));
  }, [store, toast, layers.active]);
  const link = (to: Item) => {
    const at = store.board?.middle();
    if (at) store.board!.change(at.pageId, [{ kind: 'link', layer: layers.active, at: Date.now(), x: Math.max(24, at.x - 110), y: at.y, width: 220, to: to.id, label: to.title }]);
    setAsk(null);
  };
  const follow = useCallback((l: LinkBox) => {
    const [id = '', query] = l.to.split('?');
    void store.board?.flush();
    void navigate(paths.item({ id }, Number(new URLSearchParams(query).get('page')) || undefined));
  }, [navigate, store]);

  // Paste and drop, as well as the buttons.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if ((e.target as Element | null)?.closest?.(TYPING) || document.querySelector('dialog[open]')) return;
      const image = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'));
      e.preventDefault();
      if (image) void place(image);
      else paste();
    };
    const onOver = (e: DragEvent) => e.dataTransfer?.types.includes('Files') && e.preventDefault();
    const onDrop = (e: DragEvent) => {
      const image = [...(e.dataTransfer?.files ?? [])].find((f) => f.type.startsWith('image/'));
      if (e.dataTransfer?.files.length) e.preventDefault();
      if (image) void place(image);
    };
    addEventListener('paste', onPaste);
    addEventListener('dragover', onOver);
    addEventListener('drop', onDrop);
    return () => {
      removeEventListener('paste', onPaste);
      removeEventListener('dragover', onOver);
      removeEventListener('drop', onDrop);
    };
  }, [place, paste]);

  /** Plays from a moment, or opens the player. A press on some writing then plays from there, so it stops the pens. */
  const listen = (moment: Wanted['moment']) => {
    if (!listening) {
      before.current = tool;
      setTool('pan');
      setOpen(null);
    }
    setListening((was) => ({ moment, n: (was?.n ?? 0) + 1 }));
  };
  const stopListening = () => {
    setListening(null);
    if (tool === 'pan') setTool(before.current);
  };
  const momentOf = (pageId: string, elements: readonly { at: number }[]) => {
    const page = store.board?.doc(pageId);
    // The first thing that was written, wherever it is.
    return page && [...elements].sort((a, b) => a.at - b.at).map((e) => page.heardAt(e.at)).find((m) => m) || null;
  };

  const makeCards = (from: NonNullable<typeof taping>) => void store.board?.flush().then(() => setTaping(from));
  const tapeIn = (elements: readonly InkElement[]) => elements.filter((e) => e.kind === 'tape').map((e) => e.id);

  const selectionActions: SelectionAction[] = [
    { id: 'cards', label: 'Make cards from tape', icon: IconStudy, fits: (s) => tapeIn(s.elements).length > 0, run: (s) => makeCards({ pageId: s.pageId, ids: new Set(tapeIn(s.elements)) }) },
    {
      id: 'hear', label: 'Hear what was said', icon: IconRecording, fits: (s) => !recordingNow() && !!momentOf(s.pageId, s.elements),
      run: (s) => {
        const moment = momentOf(s.pageId, s.elements);
        s.board.select(null);
        listen(moment);
      },
    },
    {
      id: 'text', label: 'Turn into text', icon: IconType, fits: (s) => writingIn(s).length > 0,
      run: (s) => {
        const page = pages.find((p) => p.id === s.pageId);
        if (page) setConvert({ page, strokes: writingIn(s) });
      },
    },
  ];
  /** Under the writing, which stays. */
  const placeText = (text: string) => {
    const { page, strokes } = convert!;
    const box = unionAll(strokes.map(bounds))!;
    const { size, colour } = prefs.text;
    const width = Math.min(page.width - 16, Math.max(180, box.width));
    const x = Math.max(8, Math.min(box.x, page.width - width - 8));
    const made = store.board?.change(page.id, [{ kind: 'text', layer: layers.active, at: Date.now(), x, y: Math.max(8, Math.min(box.y + box.height + 10, page.height - size * 2)), width, size, colour, text }]);
    setConvert(null);
    setTool('lasso');
    if (made) requestAnimationFrame(() => store.board?.select({ pageId: page.id, ids: made.map((e) => e.id) }));
  };

  const newPage = useCallback(async () => {
    const at = store.board?.current ?? count - 1;
    setAdded(await addPage(db, notebook, pages, at));
  }, [db, notebook, pages, store, count]);

  // ---- keyboard ----
  const actions = useRef<(e: KeyboardEvent) => void>(undefined);
  actions.current = (e) => {
    const board = store.board;
    if (!board || presenting || e.defaultPrevented || e.isComposing || document.querySelector('dialog[open], [role=menu]')) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest(TYPING)) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const run = (work: () => void) => {
      e.preventDefault();
      work();
    };
    const s = board.selection;
    if (mod) {
      if (key === 'z') return run(() => (e.shiftKey ? board.redo() : board.undo()));
      if (key === 'y') return run(() => board.redo());
      if (key === 'a') return run(() => {
        setTool('lasso');
        requestAnimationFrame(() => board.selectAll());
      });
      if (key === 'c' && s) return run(() => copyElements(s.elements));
      if (key === 'x' && s) return run(() => {
        copyElements(s.elements);
        board.deleteSelection();
      });
      if (key === 'd' && s) return run(() => board.paste(s.elements));
      if (key === '=' || key === '+') return run(() => board.zoomBy(1.25));
      if (key === '-') return run(() => board.zoomBy(0.8));
      if (key === '0') return run(() => board.zoomFit());
      return;
    }
    if (e.altKey) return;
    if ((key === 'Delete' || key === 'Backspace') && s) return run(() => board.deleteSelection());
    if (key === 'Escape' && s) return run(() => board.select(null));
    if (key === 'Escape' && listening) return run(stopListening);
    if (key === 'Escape' && onRead) return run(back);
    const arrow = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[key];
    if (arrow && !target?.closest('[role=toolbar], [role=radiogroup]')) {
      const [x, y] = arrow as [number, number];
      if (s) return run(() => nudge(board, x * (e.shiftKey ? 24 : 4), y * (e.shiftKey ? 24 : 4)));
      return run(() => board.scrollBy(x * 80, y * 80));
    }
    if (key === 'PageDown') return run(() => board.scrollBy(0, board.height * 0.85));
    if (key === 'PageUp') return run(() => board.scrollBy(0, -board.height * 0.85));
    if (key === 'Home') return run(() => board.goTo(0));
    if (key === 'End') return run(() => board.goTo(count - 1));
    const tools: Record<string, ToolId> = { 1: 'pen0', 2: 'pen1', 3: 'pen2', h: 'marker', e: 'erase', l: 'lasso', a: 'tape', t: 'text' };
    if (tools[key]) return run(() => choose(tools[key]!));
    if (key === 'o') return run(() => setOpen(open === 'options' ? null : 'options'));
    if (key === 'r') return run(() => board.toggleRuler());
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => actions.current!(e);
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  }, []);

  const events = {
    type: ({ pageId, x, y }: { pageId: string; x: number; y: number }, existing: Typing['existing']) => {
      const page = pages.find((p) => p.id === pageId);
      // An iPad only opens its keyboard when typing starts in the same moment as the tap.
      if (page) flushSync(() => setTyping({ page, x, y, existing }));
    },
    link: follow,
    element: (e: InkElement, pageId: string) => {
      const moment = store.board?.doc(pageId)?.heardAt(e.at);
      // Never in the lecture itself.
      if (!moment || recordingNow()) return false;
      if (listening) listen(moment);
      else toast({ text: 'Written while recording', action: { label: 'Listen', run: () => listen(moment) } });
      return true;
    },
    refused: (why: 'locked' | 'hidden') => {
      const name = LAYER_NAMES[layers.active];
      toast({
        text: `${name} is ${why}, so nothing was written`,
        action: { label: why === 'locked' ? 'Unlock' : 'Show', run: () => setLayers((l) => ({ ...l, [why]: l[why].map((v, i) => (i === l.active ? false : v)) })) },
      });
    },
    failed: (error: unknown) => {
      console.warn('A page could not be opened.', error);
      setUnreadable(true);
    },
    moved: () => {
      const pen = store.board?.input.seen.pen;
      if (prefs.fingerTip || prefs.fingerDraws || pen || !hand.tool.kind.match(/write|tape|erase/)) return;
      setPrefs({ fingerTip: true });
      toast({ text: 'Fingers move the page, and a pencil writes', action: { label: 'Draw with a finger', run: () => setPrefs({ fingerDraws: true }) } });
    },
  };

  const wide = useWide();
  const insert: MenuItem[] = [
    { label: 'Picture', icon: IconImage, onSelect: () => picker.current?.click() },
    { label: 'Link to a note or file', icon: IconLink, onSelect: () => setAsk('link') },
    { label: 'Paste', icon: IconPaste, keys: 'mod+v', onSelect: paste },
    ...(endless ? [] : ['line' as const, { label: 'Page after this one', icon: IconAdd, onSelect: () => void newPage() }, { label: 'Page with other paper', icon: IconPages, onSelect: () => setAsk('page') }]),
  ];
  const more: MenuItem[] = [
    ...(wide ? [] : [
      { label: 'Redo', icon: IconRedo, onSelect: () => store.board?.redo() },
      { label: 'Pages', icon: IconPages, onSelect: () => setShowPages(!showPages) },
      { label: 'Zoom in', icon: IconZoomIn, onSelect: () => store.board?.zoomBy(1.5) },
      { label: 'Zoom out', icon: IconZoomOut, onSelect: () => store.board?.zoomBy(1 / 1.5) },
      'line' as const,
    ]),
    { label: zoomBox ? 'Close the zoom box' : 'Zoom box', icon: IconFit, onSelect: () => setZoomBox(!zoomBox) },
    { label: store.board?.ruler ? 'Put the ruler away' : 'Ruler', icon: IconRuler, keys: 'r', onSelect: () => store.board?.toggleRuler() },
    { label: 'Layers', icon: IconLayers, onSelect: () => setOpen('layers') },
    { label: 'Move without writing', icon: IconHand, onSelect: () => choose('pan') },
    { label: 'Laser pointer', icon: IconPointer, onSelect: () => choose('laser') },
    'line',
    { label: beside ? 'Close what is beside' : 'Show something beside', icon: IconBeside, onSelect: () => setBeside(beside ? null : { id: null }) },
    ...(endless ? [] : [{ label: 'Present', icon: IconSlides, onSelect: () => setPresenting(true) }]),
    { label: listening ? 'Stop listening' : 'Listen and replay', icon: IconRecording, onSelect: () => (listening ? stopListening() : listen(null)) },
    { label: 'Make cards from tape', icon: IconStudy, onSelect: () => makeCards('all') },
    { label: 'Handwriting to text', icon: IconType, onSelect: () => void store.board?.flush().then(() => setAsk('read')) },
    { label: doc ? 'Export a marked-up PDF' : 'Export to PDF', icon: IconDownload, onSelect: () => void store.board?.flush().then(() => setAsk('export')) },
    'line',
    { label: 'Rename', icon: IconEdit, onSelect: () => setAsk('title') },
    { label: 'Writing settings', icon: IconAdjust, onSelect: () => setAsk('settings') },
    { label: 'Keyboard shortcuts', icon: IconKeyboard, onSelect: () => setAsk('keys') },
  ];

  return (
    <div className={cx(styles.window, styles[`window-${side}`], prefs.leftHanded && styles.leftHanded)}>
      <title>{`${item.title} · UniNote`}</title>
      <h1 className="u-hidden">{item.title}</h1>
      {ready && !doc && <Bookmark store={store} notebookId={notebook.id} />}
      {!presenting && (
        <Toolbar
          side={side} tool={tool} onTool={choose} onBack={back} backLabel={onRead ? 'Done writing' : `Back to ${paper?.name ?? 'the paper'}`} backKeys={onRead ? 'esc' : undefined} store={store}
          onOptions={() => setOpen(open === 'options' ? null : 'options')} optionsOpen={open === 'options'}
          onPages={() => setShowPages(!showPages)} pagesOpen={showPages} insert={insert} more={more}
        />
      )}
      <div className={styles.body}>
        {showPages && !presenting && <PagesPanel notebook={notebook} pages={pages} store={store} pictures={pictures} onClose={() => setShowPages(false)} onGo={goTo} onAdded={setAdded} />}
        <div className={styles.stage}>
          <Surface
            notebook={notebook} pages={pages} hand={hand} fingerDraws={prefs.fingerDraws || presenting} readOnly={presenting} store={store} events={events}
            onSaved={setSaved} onPictures={setPictures} className={presenting ? styles.dark : undefined}
          >
            {!presenting && <SelectionBox store={store} actions={selectionActions} onCopied={() => toast({ text: 'Copied', action: { label: 'Paste', run: paste } })} />}
            {!presenting && marks.length > 0 && <Marks store={store} pageId={sought!} boxes={marks} />}
            {!presenting && <Ruler store={store} />}
            {zoomBox && !presenting && zoomAt && <ZoomMark store={store} at={zoomAt} />}
            {typing && <TextEditor key={`${typing.page.id}/${typing.existing?.id ?? `${typing.x},${typing.y}`}`} typing={typing} layer={layers.active} store={store} onDone={() => setTyping(null)} />}
          </Surface>
          {open === 'options' && !presenting && <ToolOptions tool={tool} side={side} store={store} onCards={() => makeCards('all')} onClose={() => setOpen(null)} />}
          {open === 'layers' && !presenting && <Layers value={layers} onChange={setLayers} side={side} onClose={() => setOpen(null)} />}
          {unreadable && (
            <p role="alert" className={styles.notice}><IconAlert />Some writing here was made in a newer UniNote. Update this one to see it. Nothing has been lost.</p>
          )}
          {!presenting && <Corner store={store} pages={pages} saved={saved} endless={endless} />}
          {presenting && <Presenter store={store} laser={laser} onLaser={setLaser} onEnd={() => setPresenting(false)} />}
          {listening && !presenting && <Suspense><Listen item={item} pages={pages} store={store} wanted={listening} onClose={stopListening} /></Suspense>}
          {zoomBox && !presenting && <ZoomBox pages={pages} hand={hand} store={store} pictures={pictures} onMove={setZoomAt} onClose={() => setZoomBox(false)} />}
        </div>
        {beside && !presenting && <Beside item={item} shownId={beside.id} onShow={(id) => setBeside({ id })} onClose={() => setBeside(null)} />}
      </div>
      <input ref={picker} type="file" accept="image/*" hidden onChange={picked} />
      {ask === 'link' && <PickItem title="Link to" paperId={item.paperId} skip={item.id} onPick={link} onClose={() => setAsk(null)} />}
      {ask === 'settings' && <WritingSettings onClose={() => setAsk(null)} />}
      {ask === 'export' && <ExportDialog pages={pages} title={item.title} endless={endless} hidden={layers.hidden} onClose={() => setAsk(null)} />}
      <Suspense>
        {taping && (
          <TapeDialog
            item={item} pages={pages} current={taping === 'all' ? (store.board?.current ?? 0) : pages.findIndex((p) => p.id === taping.pageId)} hidden={layers.hidden}
            onClose={() => setTaping(null)} {...(taping === 'all' ? {} : { only: taping.ids })}
          />
        )}
        {ask === 'read' && <ReadInk item={item} pages={pages} current={store.board?.current ?? 0} onClose={() => setAsk(null)} />}
        {convert && <ConvertInk {...convert} onPlace={placeText} onClose={() => setConvert(null)} />}
      </Suspense>
      {ask === 'keys' && <Shortcuts onClose={() => setAsk(null)} />}
      {ask === 'title' && <Rename item={item} onClose={() => setAsk(null)} />}
      {ask === 'page' && <AddPage notebook={notebook} pages={pages} after={store.board?.current ?? 0} onClose={() => setAsk(null)} onAdded={setAdded} />}
    </div>
  );
}

/** Remembers the page, so that it opens there next time. On its own because it changes while scrolling. */
function Bookmark({ store, notebookId }: { store: BoardStore; notebookId: string }) {
  const db = useDb();
  const current = useBoard(store, (b) => b.current, 0);
  const opened = useRef(current);
  useEffect(() => {
    if (current === opened.current) return;
    opened.current = -1;
    const timer = setTimeout(() => void db.local.set('ink', `page:${notebookId}`, current), 600);
    return () => clearTimeout(timer);
  }, [db, notebookId, current]);
  return null;
}

function useWide() {
  const [wide, setWide] = useState(() => matchMedia('(min-width: 760px)').matches);
  useEffect(() => {
    const m = matchMedia('(min-width: 760px)');
    const on = () => setWide(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return wide;
}

/** Zoom, which page this is, and whether it is saved. */
function Corner({ store, pages, saved, endless }: { store: BoardStore; pages: InkPage[]; saved: boolean; endless: boolean }) {
  const percent = useBoard(store, (b: Board) => Math.round((b.scale / b.fitScale) * 100), 100);
  const current = useBoard(store, (b) => b.current, 0);
  const doc = useDocument();
  return (
    <div className={styles.corner}>
      <span className={styles.wideOnly}>
        <IconButton icon={IconLess} label="Zoom out" keys="mod+-" onClick={() => store.board?.zoomBy(0.8)} />
        <button type="button" className={styles.percent} aria-label={`${percent}%, fit to width`} onClick={() => store.board?.zoomFit()}>{percent}%</button>
        <IconButton icon={IconAdd} label="Zoom in" keys="mod+=" onClick={() => store.board?.zoomBy(1.25)} />
      </span>
      <span className={styles.where}>{!endless && placeName(pages, current, doc)}</span>
      <span role="status" className={styles.unsaved}>{!saved && <><IconAlert />Not saved yet</>}</span>
    </div>
  );
}

function Rename({ item, onClose }: { item: Item; onClose: () => void }) {
  const db = useDb();
  const [title, setTitle] = useState(item.title);
  return (
    <Dialog
      open onClose={onClose} title="Rename" footer={<><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary">Save</Button></>}
      onSubmit={() => void db.items.update(item.id, { title: title.trim() || item.title }).then(onClose)}
    >
      <TextField label="Title" value={title} onChange={(e) => setTitle(e.target.value)} data-autofocus maxLength={120} autoComplete="off" />
    </Dialog>
  );
}

const KEYS: [string, string][] = [
  ['1', 'First pen'], ['2', 'Second pen'], ['3', 'Third pen'], ['h', 'Highlighter'], ['e', 'Eraser'], ['l', 'Lasso'], ['a', 'Tape'], ['t', 'Text'],
  ['o', 'Tool options'], ['r', 'Ruler'], ['mod+z', 'Undo'], ['mod+shift+z', 'Redo'], ['mod+a', 'Select the page'], ['mod+c', 'Copy what is selected'],
  ['mod+v', 'Paste'], ['mod+d', 'Duplicate'], ['mod+0', 'Fit to width'], ['mod+=', 'Zoom in'], ['mod+-', 'Zoom out'],
];
function Shortcuts({ onClose }: { onClose: () => void }) {
  return (
    <Dialog open onClose={onClose} title="Keyboard shortcuts">
      <dl className={styles.keys}>{KEYS.map(([keys, does]) => <Fragment key={keys}><dt>{does}</dt><dd><Kbd keys={keys} /></dd></Fragment>)}</dl>
      <p className={styles.hint}>With a finger: two fingers tap to undo, three to redo, pinch to zoom. Arrow keys move what is selected.</p>
    </Dialog>
  );
}
