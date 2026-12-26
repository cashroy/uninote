import { checkOutline, type OutlineContext, outlineSchema, type Passage, readOutline, sizeOf } from '@uninote/ai';
import { currentTerm, type Item, type Paper } from '@uninote/core';
import { Button, EmptyState, IconAdd, IconAlert, IconFile, Progress, Select, TextField, useToast } from '@uninote/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { NotFound } from '../../app/ErrorPage';
import { Page } from '../../app/Page';
import { paths } from '../../app/paths';
import { useDb, useLibrary, useLive } from '../../data';
import { AiGate } from '../ask/AiGate';
import { useAi } from '../ask/useAi';
import { problemWords } from '../ask/words';
import { type ItemText, readFirst, readItemText, useTextState } from '../search/passages';
import styles from './capture.module.css';
import { alreadySaved, type Row, rowOf, saveOutline, weightOf } from './outline';

export default function OutlinePage() {
  const { itemId = '' } = useParams();
  const found = useLive(async (db) => {
    const item = await db.items.get(itemId);
    return { item, paper: item && (await db.papers.get(item.paperId)) };
  }, [itemId]);
  if (!found) return null;
  return found.item && found.paper ? <Outline key={itemId} item={found.item} paper={found.paper} /> : <NotFound />;
}

function Outline({ item, paper }: { item: Item; paper: Paper }) {
  const db = useDb();
  const { terms, today, settings } = useLibrary();
  const [text, setText] = useState<ItemText>();
  const reading = useTextState(item.fileId);
  useEffect(() => {
    if (item.fileId) readFirst(item.fileId);
  }, [item.fileId]);
  useEffect(() => {
    let stopped = false;
    void readItemText(db, item.id).then((t) => !stopped && setText(t));
    return () => void (stopped = true);
  }, [db, item.id, reading?.state]);

  const waiting = !text || text.state === 'waiting';
  const missing = reading?.state === 'missing';
  const passages: Passage[] = text?.pages.flatMap((t, i) => (t.trim() ? [{ itemId: item.id, title: item.title, page: i + 1, text: t }] : [])) ?? [];
  const term = terms.find((t) => t.id === paper.termId) ?? currentTerm(terms, today);
  const context: OutlineContext = {
    today, termStart: term?.startDate ?? null, dayFirst: settings.dateFormat === 'auto' ? !/^en-US/i.test(navigator.language) : settings.dateFormat !== 'mdy',
  };
  return (
    <Page title="Read the outline" detail={<><Link to={paths.item(item)}>{item.title}</Link> · <Link to={paths.paper(paper.id)}>{paper.name}</Link></>}>
      {missing ? <EmptyState icon={IconFile} title="This file is not on this device">Open it once with a connection to bring it here.</EmptyState>
        : waiting ? <Progress label="Reading the document" />
        : text.state === 'done' ? <List item={item} paper={paper} passages={passages} unit={text.unit} context={context} />
        : <EmptyState icon={IconFile} title="There are no words to read in this" action={<Link to={paths.paper(paper.id)}>Back to {paper.name}</Link>}>It may be a scan or a kind of file UniNote cannot read. A PDF or Word file with real text works best.</EmptyState>}
    </Page>
  );
}

const KINDS = [{ value: 'assignment', label: 'Assignment' }, { value: 'test', label: 'Test' }, { value: 'exam', label: 'Exam' }, { value: 'other', label: 'Other marks' }] as const;
const useful = (text: string) => (text.match(/\d ?%|\b(?:due|assessment|assignment|test|exam|quiz|essay|report|project|weight(?:ing)?)\b/gi) ?? []).length;

function List({ item, paper, passages, unit, context }: { item: Item; paper: Paper; passages: Passage[]; unit: string; context: OutlineContext }) {
  const db = useDb();
  const { ai } = useAi();
  const navigate = useNavigate();
  const toast = useToast();
  const [rows, setRows] = useState<Row[]>(() => readOutline(passages, context).map(rowOf));
  const [by, setBy] = useState<'rules' | 'ai'>('rules');
  const [known, setKnown] = useState<ReadonlySet<number>>(new Set());
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<AbortController | null>(null);
  const [tried, setTried] = useState(false);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);
  useEffect(() => {
    let stopped = false;
    void alreadySaved(db, paper.id, item.id, rows).then((k) => !stopped && setKnown(k));
    return () => void (stopped = true);
  }, [db, paper.id, item.id, rows]);

  const patch = useCallback((key: number, change: Partial<Row>) => setRows((was) => was.map((r) => (r.key === key ? { ...r, ...change } : r))), []);
  const picked = rows.filter((r) => r.include);
  const wrong = (r: Row) => r.include && (!r.title.trim() || weightOf(r.weight) === undefined);
  const total = Math.round(picked.reduce((n, r) => n + (weightOf(r.weight) ?? 0), 0) * 100) / 100;

  const readWithAi = async () => {
    const control = (running.current = new AbortController());
    setBusy(control);
    setProblem(null);
    try {
      const input = { request: '', today: context.today, termStart: context.termStart };
      // A long outline is mostly policies. Send the pages that talk about marks and dates, in their own order.
      const sent: Passage[] = [];
      for (const p of [...passages].sort((a, b) => useful(b.text) - useful(a.text))) if (sizeOf({ ...input, passages: [...sent, p] }) <= ai.maxInput) sent.push(p);
      sent.sort((a, b) => a.page! - b.page!);
      const found = checkOutline(await ai.run({ task: 'read-outline', input: { ...input, passages: sent }, schema: outlineSchema, signal: control.signal }), sent, context);
      if (control.signal.aborted) return;
      if (!found.length) return setProblem('The AI found nothing that counts toward the grade.');
      setRows(found.map(rowOf));
      setBy('ai');
      setAsking(false);
    } catch (error) {
      if (!control.signal.aborted) setProblem(problemWords(error));
    } finally {
      setBusy(null);
    }
  };
  const save = async () => {
    setTried(true);
    if (!picked.length || rows.some(wrong)) return;
    try {
      const { added, updated, undo } = await saveOutline(db, { paperId: paper.id, itemId: item.id, rows });
      void navigate(paths.paper(paper.id));
      toast({ text: [added && `${added} added`, updated && `${updated} updated`].filter(Boolean).join(', ') + ` in ${paper.name}`, undo });
    } catch (error) {
      console.warn(error);
      setProblem('It could not be saved. The device may be full. Free some space and try again.');
    }
  };

  return (
    <form
      noValidate className={styles.outline}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <p className={styles.lead}>
        {rows.length
          ? `${by === 'ai' ? 'AI found these' : 'These were found on this device, without AI'}. Check each one against the outline. Nothing is saved until you press Save.`
          : 'Nothing that counts toward the grade was found. It may be laid out in an unusual way. Let AI read it, or add things yourself.'}
      </p>
      {rows.length > 0 && (
        <ul className={styles.rows}>
          {rows.map((r, i) => <OneRow key={r.key} row={r} number={i + 1} unit={unit} known={known.has(r.key)} tried={tried} patch={patch} />)}
        </ul>
      )}
      <div className={styles.buttons}>
        <Button icon={IconAdd} onClick={() => setRows([...rows, rowOf(null)])}>Add one</Button>
        {!asking && <Button onClick={() => setAsking(true)}>Read it with AI</Button>}
      </div>
      {asking && (
        <section className={styles.ai} aria-label="Read it with AI">
          <AiGate>
            {busy ? (
              <div className={styles.busy}><Progress label="Reading the outline" /><Button size="sm" onClick={() => busy.abort()}>Stop</Button></div>
            ) : (
              <div className={styles.form}>
                <p>{rows.length ? 'This replaces the list above with what AI finds.' : 'AI reads the pages about marks and dates.'} Its dates are then checked against the outline.</p>
                <div className={styles.buttons}><Button onClick={() => void readWithAi()}>Read it now</Button><Button variant="quiet" onClick={() => setAsking(false)}>Cancel</Button></div>
              </div>
            )}
          </AiGate>
        </section>
      )}
      <div role="alert">
        {problem && <p className={styles.problem}>{problem}</p>}
        {tried && rows.some(wrong) && <p className={styles.problem}>Some lines need fixing before this can be saved.</p>}
      </div>
      {rows.length > 0 && (
        <div className={styles.end}>
          <p role="status">{total ? `Adds up to ${total}%.${total < 100 ? ' Something may be missing.' : total > 100 ? ' That is more than 100, so check for repeats.' : ''}` : 'No weights yet.'}</p>
          <Button type="submit" variant="primary" disabled={!picked.length}>{picked.length === 1 ? 'Save 1' : `Save ${picked.length}`}</Button>
        </div>
      )}
    </form>
  );
}

function OneRow({ row, number, unit, known, tried, patch }: { row: Row; number: number; unit: string; known: boolean; tried: boolean; patch: (key: number, change: Partial<Row>) => void }) {
  const { found, key } = row;
  const set = (change: Partial<Row>) => patch(key, change);
  const check = found?.check ?? {};
  const same = { date: row.date === (found?.date ?? ''), weight: row.weight === (found?.weight != null ? String(found.weight) : '') };
  const warnings = [
    check.source && 'This line could not be found in the outline.',
    same.date && check.date === 'not-in-outline' && 'This date is not in the outline.',
    same.date && check.date === 'day-or-month' && 'The day and month could be the other way round.',
    same.date && check.date === 'year-guessed' && 'The outline does not say which year.',
    same.weight && check.weight && 'This weight is not in the outline.',
  ].filter(Boolean);
  const name = row.title.trim() || `line ${number}`;
  return (
    <li className={styles.row} data-off={!row.include || undefined}>
      <input type="checkbox" className={styles.include} checked={row.include} aria-label={`Include ${name}`} onChange={(e) => set({ include: e.target.checked })} />
      <div className={styles.fields} role="group" aria-label={name}>
        <div className={styles.title}><TextField label="Title" value={row.title} maxLength={120} autoComplete="off" onChange={(e) => set({ title: e.target.value })} error={tried && row.include && !row.title.trim() ? 'Give it a title.' : null} /></div>
        <Select label="Kind" value={row.kind} options={KINDS} onChange={(kind) => set({ kind })} />
        <TextField label="Weight, %" inputMode="decimal" value={row.weight} autoComplete="off" onChange={(e) => set({ weight: e.target.value })} error={weightOf(row.weight) === undefined ? 'From 0 to 100.' : null} />
        <TextField label="Date" type="date" value={row.date} onChange={(e) => set({ date: e.target.value })} />
        <TextField label="Time" type="time" value={row.time} disabled={!row.date} onChange={(e) => set({ time: e.target.value })} />
      </div>
      {(warnings.length > 0 || found || known) && (
        <div className={styles.about}>
          {warnings.length > 0 && <p className={styles.warn}><IconAlert />{warnings.join(' ')}</p>}
          {found?.quote && <p>{found.page && <Link to={paths.item({ id: found.itemId }, found.page, found.quote)}>{unit[0]!.toUpperCase() + unit.slice(1)} {found.page}</Link>} <q>{found.quote}</q></p>}
          {(row.week || known) && <p>{[row.week && !row.date && `Week ${row.week}.`, known && 'Already saved, so this updates it.'].filter(Boolean).join(' ')}</p>}
        </div>
      )}
    </li>
  );
}
