import type { DesktopCommand } from '@uninote/core';
import { useToast } from '@uninote/ui';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { ADD_ACTIONS } from '../../app/features';
import { Loaded } from '../../app/lazy';
import { paths } from '../../app/paths';
import { useDb, useFiles, useLibrary } from '../../data';
import { addFiles } from '../papers/add';
import { recordingNow } from '../recorder/now';
import { setBusy } from './busy';
import { readDesktopFile } from './files';
import { v1Import } from './v1/service';

const PLACES: Partial<Record<DesktopCommand, string>> = {
  today: paths.today, plan: paths.plan, study: paths.study, papers: paths.papers, settings: paths.settings(), import: paths.import, moodle: paths.moodle, about: paths.settings('about'),
  updates: paths.settings('computer'),
};
const newNote = ADD_ACTIONS.find((a) => a.id === 'note')?.load;
let offered = false;

/** Does what the menu says, takes in files opened with the app, and says when a recording must not be cut short. */
export default function Background() {
  const db = useDb();
  const files = useFiles();
  const navigate = useNavigate();
  const toast = useToast();
  const { papers } = useLibrary();
  const { pathname } = useLocation();
  const [noting, setNoting] = useState(false);
  const itemId = /^\/items\/([^/]+)/.exec(pathname)?.[1];
  const inPaper = papers.find((p) => p.id === /^\/papers\/([^/]+)/.exec(pathname)?.[1])?.id ?? null;
  const ready = papers.length > 0;

  const command = useRef<(what: DesktopCommand) => void>(() => undefined);
  const take = useRef<() => Promise<void>>(async () => undefined);
  useEffect(() => {
    command.current = (what) => {
      // Something is being asked or filled in, and going elsewhere would throw it away.
      if (document.querySelector('dialog[open]')) return;
      if (what === 'new-note') return void (ready && setNoting(true));
      if (what === 'search') {
        // A document fills the window without the bar, so go to where it is.
        const press = () => dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
        if (document.querySelector('[role=search]')) return void press();
        void navigate(paths.today);
        return void setTimeout(press, 300);
      }
      const to = PLACES[what];
      if (to) void navigate(to);
      if (what === 'updates') void window.uninote!.updates.check();
    };
    take.current = async () => {
      // On the first start there is no paper to put them in yet. They wait in the main process.
      if (!ready) return;
      const opened = await window.uninote!.files.opened();
      const list = (await Promise.all(opened.map((f) => readDesktopFile(window.uninote!.files, f)))).filter((f) => f !== null);
      if (list.length < opened.length) toast({ text: 'A file could not be opened. It may have moved.' });
      if (list.length) addFiles(db, files, list, itemId ? ((await db.items.get(itemId))?.paperId ?? null) : inPaper, !!itemId);
    };
  });
  useEffect(() => {
    if (ready) void take.current();
  }, [ready]);
  useEffect(() => window.uninote!.on((event) => {
    if (event.type === 'command') command.current(event.command);
    if (event.type === 'files') void take.current();
  }), []);

  useEffect(() => {
    const look = () => setBusy('recording', recordingNow() !== null);
    look();
    const timer = setInterval(look, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const service = v1Import(db, files);
    if (offered || service.get().phase !== 'idle') return;
    offered = true;
    void service.unfinished().then((left) => {
      if (left) toast({ text: 'Not everything from version 1 has come over yet', duration: null, action: { label: 'Carry on', run: () => void navigate(paths.import) } });
    });
  }, [db, files, navigate, toast]);

  return noting && newNote ? <Loaded load={newNote} props={{ paperId: inPaper, onClose: () => setNoting(false) }} /> : null;
}
