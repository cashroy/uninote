import { reorderPapers } from '@uninote/core';
import {
  cx, Dialog, IconAdd, IconButton, IconPapers, IconPlan, IconSearch, IconSettings, IconStudy, IconToday, PaperDot, useToast,
} from '@uninote/ui';
import { type DragEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, NavLink, Outlet, ScrollRestoration, useLocation, useMatch, useNavigate } from 'react-router';
import { useDb, useLibrary, useWords } from '../data';
import { PaperDialog } from '../features/papers/PaperDialog';
import { AddSheet } from './AddSheet';
import { AskBar, fileTaker } from './AskBar';
import type { AddAction } from './feature';
import { BACKGROUND, HEADER_STATUS } from './features';
import { Extra, Loaded } from './lazy';
import { paths } from './paths';
import styles from './Shell.module.css';
import { UpdatePrompt } from './UpdatePrompt';

/** Whether files are being dragged in from outside, as opposed to a paper being moved along the row. */
const hasFiles = (e: globalThis.DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;

export function Shell() {
  const { papers, settings } = useLibrary();
  const { one, Many } = useWords();
  const navigate = useNavigate();
  const toast = useToast();
  const { pathname } = useLocation();
  const inPaper = useMatch('/papers/:paperId/*')?.params.paperId;
  const paperId = papers.find((p) => p.id === inPaper)?.id ?? null;
  const main = useRef<HTMLElement>(null);
  const askInput = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false);
  const [addingPaper, setAddingPaper] = useState(false);
  const [action, setAction] = useState<AddAction | null>(null);
  const [finding, setFinding] = useState(false);
  const [files, setFiles] = useState<File[] | null>(null);
  const [dropping, setDropping] = useState(false);

  // After moving to another page, start screen readers and the Tab key at its content.
  const lastPath = useRef(pathname);
  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    main.current?.focus({ preventScroll: true });
  }, [pathname]);

  const takeFiles = useCallback(
    (list: File[]) => {
      if (fileTaker) setFiles(list);
      else toast({ text: 'Adding files is not built yet. Nothing was added.' });
    },
    [toast],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'k') return;
      e.preventDefault();
      if (document.querySelector('dialog[open]')) return;
      // On a phone the bar is hidden and lives in a sheet instead.
      if (askInput.current?.checkVisibility?.() ?? true) askInput.current?.focus();
      else setFinding(true);
    };
    // Without these, dropping a file anywhere replaces the app with the file.
    const onOver = (e: globalThis.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDropping(true);
    };
    const onLeave = (e: globalThis.DragEvent) => !e.relatedTarget && setDropping(false);
    const onDrop = (e: globalThis.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDropping(false);
      takeFiles([...(e.dataTransfer?.files ?? [])]);
    };
    addEventListener('keydown', onKey);
    addEventListener('dragover', onOver);
    addEventListener('dragleave', onLeave);
    addEventListener('drop', onDrop);
    return () => {
      removeEventListener('keydown', onKey);
      removeEventListener('dragover', onOver);
      removeEventListener('dragleave', onLeave);
      removeEventListener('drop', onDrop);
    };
  }, [takeFiles]);

  if (!settings.welcomed && !papers.length) return <Navigate to={paths.welcome} replace />;

  const context = { paperId };
  const tab = (to: string, label: string, Icon: typeof IconToday, end = false) => (
    <NavLink to={to} end={end} className={styles.bottomTab}><Icon /><span>{label}</span></NavLink>
  );

  return (
    <div className={styles.shell}>
      <a href="#main" className={styles.skip} onClick={(e) => {
        e.preventDefault();
        main.current?.focus();
      }}>Skip to content</a>

      <header className={styles.header}>
        <nav aria-label="Main" className={styles.places}>
          <NavLink to={paths.today} end className={styles.place}>Today</NavLink>
          <NavLink to={paths.plan} className={styles.place}>Plan</NavLink>
          <NavLink to={paths.study} className={styles.place}>Study</NavLink>
        </nav>
        <Link to={paths.today} className={styles.wordmark}>UniNote</Link>
        <PaperRow current={paperId} label={Many} />
        <IconButton icon={IconAdd} label={`New ${one}`} className={styles.addPaper} onClick={() => setAddingPaper(true)} />
        <div className={styles.tools}>
          {HEADER_STATUS.map((load, i) => <Extra key={i} load={load} />)}
          <span className={styles.phoneOnly}><IconButton icon={IconSearch} label="Search" onClick={() => setFinding(true)} /></span>
          <IconButton icon={IconSettings} label="Settings" onClick={() => void navigate(paths.settings())} />
        </div>
      </header>
      <UpdatePrompt />

      <main id="main" ref={main} tabIndex={-1} className={styles.main}>
        <Outlet />
      </main>

      <div className={styles.askDock}>
        <AskBar floating context={context} inputRef={askInput} onFiles={takeFiles} />
      </div>

      <nav aria-label="Main" className={styles.bottom}>
        {tab(paths.today, 'Today', IconToday, true)}
        {tab(paths.papers, Many, IconPapers)}
        <button type="button" className={styles.add} aria-label="Add" onClick={() => setAdding(true)}><span><IconAdd /></span></button>
        {tab(paths.plan, 'Plan', IconPlan)}
        {tab(paths.study, 'Study', IconStudy)}
      </nav>

      <Dialog open={finding} onClose={() => setFinding(false)} title="Search">
        <AskBar context={context} onDone={() => setFinding(false)} onFiles={takeFiles} />
      </Dialog>
      <AddSheet
        open={adding} onClose={() => setAdding(false)}
        onPick={(picked) => {
          setAdding(false);
          setAction(picked);
        }}
        onAddPaper={() => {
          setAdding(false);
          setAddingPaper(true);
        }}
      />
      <PaperDialog open={addingPaper} onClose={() => setAddingPaper(false)} onSaved={(paper) => void navigate(paths.paper(paper.id))} />
      {action?.load && <Loaded load={action.load} props={{ paperId, onClose: () => setAction(null) }} />}
      {files && fileTaker && <Loaded load={fileTaker} props={{ files, context, onClose: () => setFiles(null) }} />}
      {BACKGROUND.map((load, i) => <Extra key={i} load={load} />)}
      {dropping && <div className={styles.drop} aria-hidden><span>Drop to add</span></div>}
      <ScrollRestoration />
    </div>
  );
}

/** Routes marked `fullWindow` render here instead, with nothing around them. */
export function FullWindow() {
  return (
    <main>
      <Outlet />
      {BACKGROUND.map((load, i) => <Extra key={i} load={load} />)}
    </main>
  );
}

function PaperRow({ current, label }: { current: string | null; label: string }) {
  const db = useDb();
  const { papers } = useLibrary();
  const row = useRef<HTMLElement>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  const measure = useCallback(() => {
    const el = row.current;
    if (!el) return;
    const left = el.scrollLeft > 2;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setEdges((was) => (was.left === left && was.right === right ? was : { left, right }));
  }, []);
  useEffect(() => {
    if (current) row.current?.querySelector('[aria-current=page]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    measure();
  }, [current, papers, measure]);
  useEffect(() => {
    if (!row.current) return;
    const watcher = new ResizeObserver(measure);
    watcher.observe(row.current);
    return () => watcher.disconnect();
  }, [measure]);

  const drop = (e: DragEvent, target: string) => {
    if (!dragged) return;
    e.preventDefault();
    const ids = papers.map((p) => p.id);
    const to = ids.indexOf(target);
    ids.splice(ids.indexOf(dragged), 1);
    ids.splice(to, 0, dragged);
    void reorderPapers(db, ids);
  };

  return (
    <nav
      ref={row} aria-label={label} onScroll={measure}
      className={cx(styles.papers, edges.left && styles.fadeLeft, edges.right && styles.fadeRight)}
    >
      {papers.map((p) => (
        <NavLink
          key={p.id} to={paths.paper(p.id)} title={p.title || undefined} draggable
          className={cx(styles.paper, over === p.id && dragged !== p.id && styles.dropTarget)}
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = 'move';
            setDragged(p.id);
          }}
          onDragOver={(e) => {
            if (!dragged) return;
            e.preventDefault();
            setOver(p.id);
          }}
          onDrop={(e) => drop(e, p.id)}
          onDragEnd={() => {
            setDragged(null);
            setOver(null);
          }}
        >
          <PaperDot colour={p.colour} />
          <span>{p.name}</span>
        </NavLink>
      ))}
    </nav>
  );
}
