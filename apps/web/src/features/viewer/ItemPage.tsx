import type { FileRecord, Item, Paper } from '@uninote/core';
import { Button, buttonClass, cx, Dialog, EmptyState, IconBack, IconBeside, IconButton, IconExternal, IconFile, IconKeyboard, IconLink, IconMore, IconSearch, Kbd, Menu, type MenuItem, useToast } from '@uninote/ui';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { NotFound } from '../../app/ErrorPage';
import type { Load } from '../../app/feature';
import { ITEM_VIEWS, PAGE_OVERLAYS } from '../../app/features';
import { Loaded } from '../../app/lazy';
import { paths } from '../../app/paths';
import { useDb, useFiles, useLive } from '../../data';
import type { SaveState } from '../notes/save';
import { placeLabel } from '../papers/kinds';
import { useItemMenu } from '../papers/useItemMenu';
import { readFirst, useTextState } from '../search/passages';
import { FindBar, PageControls } from './Controls';
import { downloadItem } from './download';
import { type Format, formatLabel, formatOf, fileSize } from './format';
import { Problem, Waiting } from './Problem';
import type { Bar, Controls, Target, ViewerProps } from './types';
import styles from './viewer.module.css';

/** Each kind of document loads its own code, the first time one is opened. */
const VIEWERS: Record<Exclude<Format, 'other'>, Load<ViewerProps>> = (() => {
  const text = () => import('./TextView');
  const media = () => import('./MediaView');
  return {
    pdf: () => import('./pdf/PdfView'), word: () => import('./office/WordView'), slides: () => import('./office/SlidesView'), sheet: () => import('./office/SheetsView'),
    image: () => import('./ImageView'), markdown: text, notebook: text, text, code: text, audio: media, video: media,
  };
})();
const notePage = () => import('./NotePage');
const beside = () => import('./NotesBeside');

const NOTHING = { at: 0, count: 0 };
const typingIn = (el: EventTarget | null) => !!(el as Element | null)?.closest?.('input, textarea, select, [contenteditable="true"]');

export default function ItemPage() {
  const { itemId = '' } = useParams();
  const found = useLive(async (db) => {
    const item = await db.items.get(itemId);
    const [paper, recording] = await Promise.all([item && db.papers.get(item.paperId), item?.recordingId ? db.recordings.get(item.recordingId) : undefined]);
    const fileId = item?.fileId ?? recording?.fileId;
    return { item, paper, file: fileId ? await db.files.get(fileId) : undefined };
  }, [itemId]);
  if (!found) return null;
  if (!found.item) return <NotFound />;
  const { item } = found;
  const view = ITEM_VIEWS.find((v) => v.appliesTo(item));
  if (view) return <Loaded key={itemId} load={view.load} props={{ item }} />;
  return <OpenItem key={itemId} item={found.item} paper={found.paper} file={found.file} />;
}

function OpenItem({ item, paper, file }: { item: Item; paper: Paper | undefined; file: FileRecord | undefined }) {
  const db = useDb();
  const files = useFiles();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [query] = useSearchParams();
  const passed = location.state as { note?: string } | null;

  const [controls, setControls] = useState<Controls | null>(null);
  const [page, setPage] = useState(1);
  const [percent, setPercent] = useState(100);
  const [found, setFound] = useState(NOTHING);
  const [finding, setFinding] = useState(false);
  const [side, setSide] = useState<{ note: string | null } | null>(passed?.note ? { note: passed.note } : null);
  const [saving, setSaving] = useState<SaveState>('saved');
  const [showKeys, setShowKeys] = useState(false);
  const root = useVisibleHeight();
  const isNote = !!item.noteId;

  // Back to wherever this was opened from, or to its paper when it was opened by its address.
  const back = useCallback(() => {
    if (((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0) void navigate(-1);
    else void navigate(paper ? paths.paper(paper.id) : paths.today, { replace: true });
  }, [navigate, paper]);

  const [asked, words] = [Number(query.get('page')) || null, query.get('text')];
  const last = useLast(item.id);
  const target = useMemo<Target | null>(
    () => (last === undefined ? null : asked || words ? { page: asked, text: words, key: location.key } : { page: last, text: null, key: location.key }),
    [asked, words, last, location.key],
  );
  const bar = useMemo<Bar>(() => ({
    ready: (c) => {
      setControls(c);
      setFound(NOTHING);
    },
    page: setPage, size: setPercent, found: setFound,
  }), []);
  useEffect(() => {
    if (!controls || controls.total < 2) return;
    const timer = setTimeout(() => void db.local.set('viewer', item.id, page), 400);
    return () => clearTimeout(timer);
  }, [db, item.id, page, controls]);

  const readable = useTextState(item.fileId);
  useEffect(() => {
    if (item.fileId) readFirst(item.fileId);
  }, [item.fileId]);
  const scanned = readable?.state === 'empty';

  const menu = useItemMenu(item, { onDeleted: back });
  const pinnedTo = useLive(async (db) => {
    const to = item.noteId ? (await db.notes.get(item.noteId))?.itemId : null;
    return (to && (await db.items.get(to))) || null;
  }, [item.noteId]);
  const more: MenuItem[] = [
    ...(isNote ? [{ label: 'Keyboard shortcuts', icon: IconKeyboard, onSelect: () => setShowKeys(true) }] : []),
    ...menu.items,
  ];
  const download = useCallback(async () => {
    if (!(await downloadItem(db, files, item))) toast({ text: 'This file is not on this device yet.' });
  }, [db, files, item, toast]);

  const actions = useRef({ back, finding, controls, page, side });
  actions.current = { back, finding, controls, page, side };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const { controls: c, page: now, ...a } = actions.current;
      if (e.defaultPrevented || e.isComposing || document.querySelector('dialog[open], [role=menu]')) return;
      const mod = e.ctrlKey || e.metaKey;
      const run = (work: () => void) => {
        e.preventDefault();
        work();
      };
      if (mod && !e.altKey && e.key.toLowerCase() === 'f' && c?.find) return run(() => setFinding(true));
      if (mod && c?.zoom && ['=', '+', '-', '0'].includes(e.key)) return run(() => c.zoom!(e.key === '0' ? undefined : e.key === '-' ? 1 / 1.2 : 1.2));
      if (e.key === 'Escape') {
        if (a.finding) return run(() => setFinding(false));
        // While writing, the first Escape only leaves the text.
        if (typingIn(e.target)) return run(() => (document.activeElement as HTMLElement | null)?.blur());
        return run(a.back);
      }
      if (mod || e.altKey || typingIn(e.target) || !c?.goTo || c.unit === 'part' || c.total < 2) return;
      if (e.key === 'ArrowRight') run(() => c.goTo!(Math.min(c.total, now + 1)));
      if (e.key === 'ArrowLeft') run(() => c.goTo!(Math.max(1, now - 1)));
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  const detail = [paper?.name, placeLabel(item), file && !item.recordingId && formatLabel(file), scanned && 'Scanned, no words to search'].filter(Boolean).join(' · ');
  return (
    <div ref={root} className={styles.window}>
      <title>{`${item.title} · UniNote`}</title>
      <header className={styles.top}>
        <IconButton icon={IconBack} label={`Back to ${paper?.name ?? 'Today'}`} keys="esc" onClick={back} />
        {finding && controls ? <FindBar controls={controls} found={found} noText={scanned} onClose={() => setFinding(false)} /> : (
          <>
            <div className={styles.name}><h1>{item.title}</h1><p>{detail}</p></div>
            {isNote && <span className={styles.saved} role="status">{saving === 'saving' ? 'Saving' : saving === 'failed' ? 'Not saved yet' : 'Saved'}</span>}
            {pinnedTo && <IconButton icon={IconBeside} label={`Show beside ${pinnedTo.title}`} onClick={() => void navigate(paths.item(pinnedTo), { state: { note: item.noteId } })} />}
            {controls?.find && <IconButton icon={IconSearch} label="Find" keys="mod+f" onClick={() => setFinding(true)} />}
            {!isNote && item.type !== 'link' && (
              <IconButton icon={IconBeside} label={side ? 'Hide note' : 'Note beside this'} aria-pressed={!!side} className={cx(side && styles.on)} onClick={() => setSide(side ? null : { note: null })} />
            )}
            <Menu label={item.title} items={more}><IconButton icon={IconMore} label="More" /></Menu>
          </>
        )}
      </header>
      <div className={cx(styles.body, side && styles.withSide)}>
        <div className={styles.stage}>
          {isNote ? (target && <Loaded load={notePage} props={{ item, target, bar, onState: setSaving }} />)
            : item.type === 'link' ? <LinkItem item={item} />
            : <Contents item={item} file={file} target={target} bar={bar} onDownload={() => void download()} />}
          {file && controls?.overlay && PAGE_OVERLAYS.filter((o) => o.appliesTo?.(item) ?? true).map((o, i) => <Loaded key={i} load={o.load} props={{ item, file, pages: controls.overlay! }} />)}
          {controls && <PageControls controls={controls} page={page} percent={percent} />}
        </div>
        {side && <Loaded load={beside} props={{ item, noteId: side.note, onNote: (note: string | null) => setSide({ note }), onClose: () => setSide(null) }} />}
      </div>
      {menu.dialogs}
      {showKeys && <Shortcuts onClose={() => setShowKeys(false)} />}
    </div>
  );
}

function Contents({ item, file, target, bar, onDownload }: { item: Item; file: FileRecord | undefined; target: Target | null; bar: Bar; onDownload: () => void }) {
  const files = useFiles();
  const [blob, setBlob] = useState<Blob | null>();
  const [getting, setGetting] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const id = file?.id;
  const record = useRef(file);
  record.current = file;
  useEffect(() => {
    if (!id) return setBlob(null);
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    // Sync may be bringing it here right now, or may only just have signed in.
    let asked = false;
    let found = false;
    const look = async () => {
      let b = await files.read(record.current!).catch(() => undefined);
      if (!b && !stopped) {
        setBlob(null);
        if (files.source && !asked) {
          // Once for each visit or press. A download that fails over and over would only waste data.
          asked = true;
          setGetting(true);
          b = await files.open(record.current!).catch(() => undefined);
          if (!stopped) setGetting(false);
          if (b) readFirst(record.current!.id);
        }
      }
      if (stopped) return;
      if (b) {
        found = true;
        setBlob(b);
      }
      else timer = setTimeout(() => void look(), 3000);
    };
    void look();
    const again = () => !found && setAttempt((n) => n + 1);
    window.addEventListener('online', again);
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener('online', again);
    };
  }, [files, id, attempt]);
  if (blob === undefined || !target) return <Waiting />;
  if (!file || !blob) {
    if (getting) return <Waiting />;
    return (
      <Problem title="This file is not on this device" action={files.source && <Button variant="primary" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>}>
        {files.source ? 'It could not be downloaded from your Drive. Check your connection, or open UniNote on the device you added it on.' : 'It opens by itself once it arrives. Until then, open it on the device you added it on.'}
      </Problem>
    );
  }
  const format = formatOf(file);
  if (format === 'other') {
    return (
      <div className={styles.middle}>
        <EmptyState icon={IconFile} title="Download this file to open it" action={<Button variant="primary" onClick={onDownload}>Download</Button>}>
          UniNote cannot show {formatLabel(file)} files. This one is {fileSize(file.size)}, and is kept exactly as you added it.
        </EmptyState>
      </div>
    );
  }
  return <Loaded load={VIEWERS[format]} props={{ blob, file, item, target, bar, onDownload }} />;
}

function LinkItem({ item }: { item: Item }) {
  const safe = item.url && /^https?:\/\//i.test(item.url) ? item.url : null;
  return (
    <div className={styles.link}>
      <EmptyState icon={IconLink} title={item.title} action={safe && <a className={buttonClass({ variant: 'primary' })} href={safe} target="_blank" rel="noopener noreferrer"><IconExternal />Open link</a>}>
        {safe ?? 'This link has no address that can be opened.'}
      </EmptyState>
    </div>
  );
}

function Shortcuts({ onClose }: { onClose: () => void }) {
  const [list, setList] = useState<[string, string][]>([]);
  useEffect(() => void import('../notes/commands').then((m) => setList(m.SHORTCUTS)), []);
  return (
    <Dialog open onClose={onClose} title="Keyboard shortcuts">
      <dl className={styles.keys}>{list.map(([keys, does]) => <Fragment key={keys}><dt>{does}</dt><dd><Kbd keys={keys} /></dd></Fragment>)}</dl>
    </Dialog>
  );
}

/** The page it was left at. Undefined until known. */
function useLast(itemId: string): number | null | undefined {
  const db = useDb();
  const [last, setLast] = useState<number | null>();
  useEffect(() => void db.local.get<number>('viewer', itemId).catch(() => undefined).then((p) => setLast(p ?? null)), [db, itemId]);
  return last;
}

/** Keeps the page above the on-screen keyboard. An iPhone slides it underneath instead. */
function useVisibleHeight() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const update = () => {
      const el = root.current;
      if (!el || view.scale > 1.01) return;
      const keyboard = innerHeight - view.height > 80;
      if (keyboard) el.style.setProperty('--visible-height', `${view.height}px`);
      else el.style.removeProperty('--visible-height');
      el.style.top = keyboard ? `${view.offsetTop}px` : '';
    };
    view.addEventListener('resize', update);
    view.addEventListener('scroll', update);
    return () => {
      view.removeEventListener('resize', update);
      view.removeEventListener('scroll', update);
    };
  }, []);
  return root;
}
