import type { InkPage, Item } from '@uninote/core';
import { Button, Dialog, Progress, SegmentedControl, useToast } from '@uninote/ui';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { paths } from '../../app/paths';
import { useDb, useFiles } from '../../data';
import { useDocument } from './document';
import styles from './ink.module.css';
import { countTape, makeTapeCards } from './tapeCards';

const cards = (n: number) => `${n} ${n === 1 ? 'card' : 'cards'}`;

/** Turns tape into cards. `only` is a selection of strips on this page. */
export default function TapeDialog({ item, pages, current, only, hidden, onClose }: {
  item: Item; pages: InkPage[]; current: number; only?: ReadonlySet<string>; hidden: readonly boolean[]; onClose: () => void;
}) {
  const db = useDb();
  const files = useFiles();
  const doc = useDocument();
  const toast = useToast();
  const navigate = useNavigate();
  const [scope, setScope] = useState<'page' | 'all'>('page');
  const [found, setFound] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  const start = useRef({ pages, page: pages[current]!, only });
  useEffect(() => {
    let stopped = false;
    const { pages, page, only } = start.current;
    if (only) return setFound(only.size);
    void countTape(db, scope === 'page' ? [page] : pages).then((n) => !stopped && setFound(n), (e) => console.warn('The tape could not be counted.', e));
    return () => void (stopped = true);
  }, [db, scope]);
  const make = async () => {
    const control = (stop.current = new AbortController());
    setBusy(true);
    setFailed(false);
    try {
      const { pages, page, only } = start.current;
      const { added, kept, itemId } = await makeTapeCards(db, files, { item, pages, from: scope === 'page' ? [page] : pages, doc, hidden, signal: control.signal, ...(only ? { only } : {}) });
      if (control.signal.aborted) return;
      toast({
        text: added ? `${cards(added)} added${kept ? `, ${kept} already there` : ''}` : kept ? `No new cards. ${kept === 1 ? 'This one was' : 'These were'} already there` : 'No cards made. You deleted these before',
        action: { label: 'Open', run: () => void navigate(paths.item({ id: itemId })) },
      });
      onClose();
    } catch (error) {
      if (control.signal.aborted) return;
      console.warn('The cards could not be made.', error);
      setFailed(true);
      setBusy(false);
    }
  };
  return (
    <Dialog
      open onClose={onClose} title="Make cards from tape"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!found || busy} onClick={() => void make()}>{found ? `Make ${cards(found)}` : 'Make cards'}</Button></>}
    >
      <div className={styles.form}>
        {!only && pages.length > 1 && (
          <SegmentedControl label="Which tape" wide value={scope} onChange={(s) => {
            setFound(null);
            setScope(s);
          }} options={[{ value: 'page', label: 'This page' }, { value: 'all', label: 'All pages' }]} />
        )}
        <p>Each strip of tape becomes a card. The front shows that part of the page with the tape on, and the back shows what is under it. You go over them in Study, and each one leads back here.</p>
        {found === 0 && <p role="status">There is no tape here yet. Choose the tape and draw a strip over an answer.</p>}
        {busy && <Progress label="Making the cards" />}
        <div role="alert">{failed && <p>The cards could not be made. Nothing was changed. Try again.</p>}</div>
      </div>
    </Dialog>
  );
}
