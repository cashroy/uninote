import { archivePaper, type Paper, unarchivePaper } from '@uninote/core';
import {
  Button, IconArchive, IconButton, IconCheck, IconDown, IconEdit, IconMore, IconNote, IconPapers, ListRow, Menu, PaperDot, Sheet, useToast,
} from '@uninote/ui';
import { type TouchEvent, useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useNavigate, useParams } from 'react-router';
import { NotFound } from '../../app/ErrorPage';
import type { AddAction, PaperAction } from '../../app/feature';
import { ADD_ACTIONS, PAPER_ACTIONS, PAPER_TABS } from '../../app/features';
import { Loaded } from '../../app/lazy';
import { Page } from '../../app/Page';
import { paths } from '../../app/paths';
import { useCurrentWeek, useDb, useLibrary, useLive, useWords } from '../../data';
import { newNote } from '../notes/save';
import { FileButton } from './FileButton';
import { rememberPaper } from './last';
import { PaperDialog } from './PaperDialog';
import styles from './papers.module.css';

export default function PaperPage() {
  const { paperId = '' } = useParams();
  const found = useLive(async (db) => ({ paper: await db.papers.get(paperId) }), [paperId]);
  if (!found) return null;
  return found.paper ? <OnePaper key={paperId} paper={found.paper} /> : <NotFound />;
}

function OnePaper({ paper }: { paper: Paper }) {
  const db = useDb();
  const { papers } = useLibrary();
  const { one, Many } = useWords();
  const week = useCurrentWeek(paper);
  const navigate = useNavigate();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [adding, setAdding] = useState<AddAction | null>(null);
  const [acting, setActing] = useState<PaperAction | null>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => rememberPaper(paper.id), [paper.id]);

  const archive = async () => {
    await archivePaper(db, paper.id);
    toast({ text: `${paper.name} archived`, undo: () => unarchivePaper(db, paper.id) });
    void navigate(paths.allPapers);
  };

  // Swiping the title moves to the next paper. Tapping it does the same job with a list.
  const swipe = {
    onTouchStart: (e: TouchEvent) => {
      const t = e.touches[0];
      touch.current = t && e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null;
    },
    onTouchEnd: (e: TouchEvent) => {
      const [from, to] = [touch.current, e.changedTouches[0]];
      touch.current = null;
      if (!from || !to) return;
      const dx = to.clientX - from.x;
      if (Math.abs(dx) < 60 || Math.abs(dx) < 2 * Math.abs(to.clientY - from.y)) return;
      const next = papers[papers.findIndex((p) => p.id === paper.id) + (dx < 0 ? 1 : -1)];
      if (next) void navigate(paths.paper(next.id), { replace: true });
    },
  };

  const detail = [paper.title, paper.archivedAt ? 'Archived' : week && `Week ${week}`].filter(Boolean).join(' · ');
  return (
    <Page
      title={paper.name}
      heading={
        <div className={styles.heading} {...swipe}>
          <PaperDot colour={paper.colour} />
          <h1 style={{ minWidth: 0 }}>
            <span className={styles.plainName}>{paper.name}</span>
            <button type="button" className={styles.switcher} aria-haspopup="dialog" onClick={() => setSwitching(true)}>
              <span>{paper.name}</span><IconDown />
            </button>
          </h1>
        </div>
      }
      detail={detail || undefined}
      actions={
        <>
          <span className={styles.adding}>
            <Button icon={IconNote} onClick={() => void newNote(db, { paperId: paper.id, week: week ?? null }).then((id) => navigate(paths.item({ id })))}>New note</Button>
            {ADD_ACTIONS.filter((a) => a.inPaper && a.load).map((a) => <Button key={a.id} icon={a.icon} onClick={() => setAdding(a)}>{a.label}</Button>)}
            <FileButton paperId={paper.id} variant="primary" />
          </span>
          {paper.archivedAt && <Button size="sm" onClick={() => void unarchivePaper(db, paper.id)}>Bring back</Button>}
          <Menu
            label={`${paper.name} options`}
            items={[
              { label: `Edit ${one}`, icon: IconEdit, onSelect: () => setEditing(true) },
              ...PAPER_ACTIONS.map((a) => ({ label: a.label, icon: a.icon, onSelect: () => setActing(a) })),
              { label: `All ${Many.toLowerCase()}`, icon: IconPapers, onSelect: () => void navigate(paths.allPapers) },
              ...(paper.archivedAt ? [] : (['line', { label: `Archive ${one}`, icon: IconArchive, onSelect: () => void archive() }] as const)),
            ]}
          >
            <IconButton icon={IconMore} label="More" />
          </Menu>
        </>
      }
    >
      <nav aria-label={paper.name} className={`u-tabs ${styles.tabs}`}>
        {PAPER_TABS.map((t) => (
          <NavLink key={t.path} to={paths.paper(paper.id, t.path)} end={t.path === ''} className="u-tab">{t.label}</NavLink>
        ))}
      </nav>
      <Outlet context={paper} />
      {adding?.load && <Loaded load={adding.load} props={{ paperId: paper.id, onClose: () => setAdding(null) }} />}
      {acting && <Loaded load={acting.load} props={{ paper, onClose: () => setActing(null) }} />}
      <PaperDialog open={editing} paper={paper} onClose={() => setEditing(false)} />
      <Sheet open={switching} onClose={() => setSwitching(false)} title={Many}>
        <ul className={styles.list}>
          {papers.map((p) => (
            <li key={p.id}>
              <ListRow
                title={p.name} detail={p.title} lead={<PaperDot colour={p.colour} />}
                trail={p.id === paper.id && <><span className="u-hidden">Open now</span><IconCheck /></>}
                onClick={() => {
                  setSwitching(false);
                  void navigate(paths.paper(p.id));
                }}
              />
            </li>
          ))}
        </ul>
        <Button wide onClick={() => void navigate(paths.allPapers)}>Arrange or archive</Button>
      </Sheet>
    </Page>
  );
}
