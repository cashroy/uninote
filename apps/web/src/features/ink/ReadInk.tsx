import type { InkPage, Item } from '@uninote/core';
import type { Stroke } from '@uninote/ink';
import { Button, Dialog, IconCopy, Progress, SegmentedControl, TextArea, useToast } from '@uninote/ui';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { paths } from '../../app/paths';
import { useDb } from '../../data';
import { AiGate } from '../ask/AiGate';
import { useAi } from '../ask/useAi';
import { problemWords } from '../ask/words';
import { itemHref } from '../notes/pictures';
import { newNote } from '../notes/save';
import { placeName, useDocument } from './document';
import styles from './ink.module.css';
import { usePrefs } from './prefs';
import { correct, look, readPage, readStrokes } from './reading';
import { docPageOf } from './words';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function useCopy() {
  const toast = useToast();
  return (text: string) => void navigator.clipboard.writeText(text).then(() => toast({ text: 'Copied' }), () => toast({ text: 'It could not be copied. Select the words and copy them yourself' }));
}

/** Said before anything is sent, next to the button that sends it. */
function Sent({ children }: { children?: ReactNode }) {
  const { engine } = useAi();
  return (
    <p className={styles.hint}>
      {engine === 'claude' ? 'Claude reads it, and Anthropic charges you for each page.' : 'AI reads it, so this uses some of your AI for the day.'} Only a picture of the handwriting is sent. {children}Your writing stays as it is.
    </p>
  );
}

/** The words on a page or in everything: reads what has not been read, and lets the student correct and use it. */
export function ReadInk({ item, pages, current, onClose }: { item: Item; pages: InkPage[]; current: number; onClose: () => void }) {
  const db = useDb();
  const doc = useDocument();
  const navigate = useNavigate();
  const copy = useCopy();
  const toast = useToast();
  const [prefs, setPrefs] = usePrefs();
  const { engine } = useAi();
  const [scope, setScope] = useState<'page' | 'all'>('page');
  const [unread, setUnread] = useState<ReadonlyMap<string, 'new' | 'changed'> | null>(null);
  const [empty, setEmpty] = useState(false);
  const page = pages[current]!;
  const latest = useRef(pages);
  latest.current = pages;

  // Which pages have writing that was never read. This page first, then the rest if they are wanted.
  const version = pages.map((p) => p.reading?.ink ?? '').join();
  useEffect(() => {
    let stopped = false;
    void (async () => {
      const found = new Map<string, 'new' | 'changed'>();
      for (const p of scope === 'page' ? [latest.current[current]!] : latest.current) {
        const { unread: state, stamp } = await look(db, p);
        if (stopped) return;
        if (scope === 'page') setEmpty(!stamp);
        if (state) found.set(p.id, state);
      }
      setUnread(found);
    })().catch((e) => console.warn('The pages could not be looked at.', e));
    return () => void (stopped = true);
  }, [db, scope, current, version]);

  const wanted = scope === 'page' ? [page] : pages;
  const todo = wanted.filter((p) => unread?.has(p.id));
  const has = wanted.filter((p) => p.reading?.text);
  const text = has.map((p) => p.reading!.text).join('\n\n');
  const corrected = todo.filter((p) => p.reading?.edited).length;

  const makeNote = async () => {
    const body = has.map((p) => {
      const at = pages.indexOf(p);
      const name = placeName(pages, at, doc);
      return `${p.reading!.text}\n\n[${name}](${itemHref(item.id)}?page=${doc ? docPageOf(pages, at) : at + 1})`;
    }).join('\n\n');
    const id = await newNote(db, { paperId: item.paperId, week: item.week, title: `${item.title}, typed`, body: `*Typed from handwriting by AI. Check it against the pages.*\n\n${body}` });
    toast({ text: 'Typed note made', action: { label: 'Open', run: () => void navigate(paths.item({ id })) } });
    onClose();
  };

  return (
    <Dialog
      open onClose={onClose} title="Handwriting to text"
      footer={<><Button disabled={!text} icon={IconCopy} onClick={() => copy(text)}>Copy</Button><Button disabled={!text} variant={todo.length ? 'secondary' : 'primary'} onClick={() => void makeNote()}>Make a typed note</Button></>}
    >
      <div className={styles.form}>
        {pages.length > 1 && (
          <SegmentedControl label="What to read" wide value={scope} onChange={(s) => {
            setUnread(null);
            setScope(s);
          }} options={[{ value: 'page', label: 'This page' }, { value: 'all', label: 'All pages' }]} />
        )}
        {scope === 'page' && has.length > 0 && <Correct key={`${page.id}/${page.reading!.at}`} page={page} name={placeName(pages, current, doc)} />}
        {scope === 'all' && unread && <p role="status">{has.length ? `${plural(has.length, 'page')} can be searched and copied.` : 'No page has been read yet.'}{todo.length ? ` ${plural(todo.length, 'page')} ${todo.length === 1 ? 'has' : 'have'} writing to read.` : has.length ? ' There is nothing new to read.' : ''}</p>}
        {scope === 'page' && empty && <p role="status">There is no handwriting on this page yet.</p>}
        {scope === 'page' && !empty && unread && !todo.length && !has.length && <p role="status">No words were found on this page.</p>}
        {todo.length > 0 && (
          <>
            {scope === 'page' && has.length > 0 && <p role="status">This page has changed since it was read.</p>}
            <Sent>{corrected > 0 && 'Reading again replaces your corrections. '}</Sent>
            <AiGate onLeave={onClose}><Go pages={todo} /></AiGate>
          </>
        )}
        <label className={styles.switch}>
          <input type="checkbox" checked={prefs.autoRead} onChange={(e) => setPrefs({ autoRead: e.target.checked })} />
          <span>Read new writing by itself<small>So that you can always search it. Each page waits until you have left it, and is only read again if you change it. {engine === 'claude' ? 'This is not done with a Claude key, because each page costs you money.' : 'Uses your AI for the day.'}</small></span>
        </label>
      </div>
    </Dialog>
  );
}

function Correct({ page, name }: { page: InkPage; name: string }) {
  const db = useDb();
  const [text, setText] = useState(page.reading!.text);
  const latest = useRef(text);
  latest.current = text;
  const save = useCallback(() => {
    if (latest.current !== page.reading!.text) void correct(db, page, latest.current).catch((e) => console.warn('The correction could not be saved.', e));
  }, [db, page]);
  // Closing with Escape keeps it too.
  useEffect(() => () => save(), [save]);
  return <TextArea label={`Words on ${name.replace(/^[A-Z]/, (c) => c.toLowerCase())}`} hint="Read by AI, so check it. [?] is a word it could not read." rows={8} value={text} onChange={(e) => setText(e.target.value)} />;
}

function Go({ pages }: { pages: InkPage[] }) {
  const db = useDb();
  const { ai } = useAi();
  const [done, setDone] = useState<{ n: number; of: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  const start = async () => {
    const control = (stop.current = new AbortController());
    setProblem(null);
    const list = pages;
    let n = 0;
    try {
      for (const page of list) {
        setDone({ n, of: list.length });
        await readPage(db, ai, page, control.signal);
        n++;
      }
    } catch (error) {
      // What was read before this is kept.
      setProblem(control.signal.aborted ? null : problemWords(error));
    }
    setDone(null);
  };
  if (done) {
    return (
      <div className={styles.form}>
        <Progress label={done.of > 1 ? `Reading page ${done.n + 1} of ${done.of}` : 'Reading the page'} />
        <Button onClick={() => stop.current?.abort()}>Stop</Button>
      </div>
    );
  }
  return (
    <>
      <div role="alert">{problem && <p>{problem}</p>}</div>
      <Button variant="primary" onClick={() => void start()}>{problem ? 'Try again' : pages.length > 1 ? `Read ${pages.length} pages` : 'Read this page'}</Button>
    </>
  );
}

/** What was read from a selection in this sitting, so that asking twice about the same ink costs nothing. */
const known = new Map<string, string>();

/** Turns some writing into text that can be put next to it or copied. */
export function ConvertInk({ page, strokes, onPlace, onClose }: { page: InkPage; strokes: readonly Stroke[]; onPlace: (text: string) => void; onClose: () => void }) {
  const key = `${page.turned}/${strokes.map((s) => `${s.at}:${s.points.length}`).sort().join()}`;
  const [text, setText] = useState(known.get(key) ?? null);
  const copy = useCopy();
  return (
    <Dialog
      open onClose={onClose} title="Turn into text"
      {...(text ? { footer: <><Button icon={IconCopy} onClick={() => copy(text)}>Copy</Button><Button variant="primary" onClick={() => onPlace(text)}>Put it on the page</Button></> } : {})}
    >
      <div className={styles.form}>
        {text === null ? (
          <>
            <Sent />
            <AiGate onLeave={onClose}>
              <GoStrokes page={page} strokes={strokes} onRead={(t) => {
                known.set(key, t);
                setText(t);
              }} />
            </AiGate>
          </>
        ) : !known.get(key) ? <p role="status">No words were found in this writing.</p>
          : <TextArea label="Text" hint="Read by AI, so check it. [?] is a word it could not read. It goes under your writing." rows={6} data-autofocus value={text} onChange={(e) => setText(e.target.value)} />}
      </div>
    </Dialog>
  );
}

function GoStrokes({ page, strokes, onRead }: { page: InkPage; strokes: readonly Stroke[]; onRead: (text: string) => void }) {
  const { ai } = useAi();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  const start = async () => {
    const control = (stop.current = new AbortController());
    setBusy(true);
    setProblem(null);
    try {
      onRead(await readStrokes(ai, strokes, page, control.signal));
    } catch (error) {
      if (control.signal.aborted) return;
      setProblem(problemWords(error));
      setBusy(false);
    }
  };
  if (busy) return <Progress label="Reading the writing" />;
  return (
    <>
      <div role="alert">{problem && <p>{problem}</p>}</div>
      <Button variant="primary" onClick={() => void start()}>{problem ? 'Try again' : 'Read it'}</Button>
    </>
  );
}
