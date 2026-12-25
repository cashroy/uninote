import type { MoodleCourse, MoodleFile, MoodleProblem, MoodleResult } from '@uninote/core';
import { Button, Progress, Select, TextField } from '@uninote/ui';
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Page } from '../../../app/Page';
import { useDb, useFiles, useLibrary, useWords } from '../../../data';
import { addFiles } from '../../papers/add';
import styles from '../desktop.module.css';
import { readDesktopFile } from '../files';

const PROBLEMS: Record<MoodleProblem, string> = {
  'bad-address': 'That is not an address UniNote can open. Copy it from your browser while you are on your Moodle. It starts with https.',
  closed: 'The connection to Moodle was closed. Connect again.',
  'signed-out': 'Your Moodle signed you out. Connect again.',
  busy: 'Your Moodle asked us to slow down, so this stopped. Try again in a few minutes.',
  offline: 'Your Moodle could not be reached. Check your connection and try again.',
  'not-moodle': 'That site does not look like a Moodle.',
  'not-a-file': 'Moodle shows this as a page and not as a file.',
  'too-large': 'It is larger than 500 MB.',
  failed: 'Your Moodle answered in a way UniNote does not understand yet.',
};
/** Kept on this device, so that they do not have to find the address again. Never more than the site. */
const AREA = 'moodle';

type Step =
  | { at: 'start' }
  | { at: 'signing-in'; site: string }
  | { at: 'courses'; list: MoodleCourse[] }
  | { at: 'fetching'; done: number; total: number; name: string };

export default function MoodlePage() {
  const moodle = window.uninote!.moodle;
  const db = useDb();
  const store = useFiles();
  const { papers } = useLibrary();
  const { one } = useWords();
  const [saved, setSaved] = useState<string>();
  const [typed, setTyped] = useState<string | null>(null);
  const [step, setStep] = useState<Step>({ at: 'start' });
  const [course, setCourse] = useState('');
  const [files, setFiles] = useState<MoodleFile[] | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [paperId, setPaperId] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [left, setLeft] = useState<string[]>([]);
  const stopped = useRef(false);
  const address = typed ?? saved ?? '';

  useEffect(() => void db.local.get<string>(AREA, 'address').then((a) => setSaved(a ?? '')), [db]);

  /** Shows what went wrong, and goes back to the start when the connection is gone. */
  const check = useCallback(<T,>(result: MoodleResult<T>): T | null => {
    if (result.ok) return result.value;
    setProblem(PROBLEMS[result.problem]);
    if (result.problem === 'closed' || result.problem === 'signed-out') {
      setStep({ at: 'start' });
      setFiles(null);
      setCourse('');
    }
    return null;
  }, []);

  useEffect(() => window.uninote!.on((event) => {
    if (event.type !== 'moodle') return;
    if (event.state === 'closed') return setStep((s) => (s.at === 'signing-in' ? { at: 'start' } : s));
    void moodle.courses().then((result) => {
      const list = check(result);
      if (list) setStep({ at: 'courses', list });
      else setStep({ at: 'start' });
    });
  }), [moodle, check]);
  // Leaving signs out here, so that nothing stays open behind the student's back.
  useEffect(() => () => {
    stopped.current = true;
    void moodle.close();
  }, [moodle]);

  const connect = async (e: FormEvent) => {
    e.preventDefault();
    setProblem(null);
    setBusy(true);
    const opened = check(await moodle.open(address));
    setBusy(false);
    if (!opened) return;
    setStep((s) => (s.at === 'start' ? { at: 'signing-in', site: opened.site } : s));
    await db.local.set(AREA, 'address', opened.site.includes('localhost') || /^127\./.test(opened.site) ? address : `https://${opened.site}`);
  };
  const openCourse = async (id: string, list: MoodleCourse[]) => {
    setCourse(id);
    setFiles(null);
    setPicked(new Set());
    setProblem(null);
    setLeft([]);
    if (!id) return;
    const name = list.find((c) => c.id === id)!.name.toLowerCase().replace(/[^a-z0-9]/g, '');
    setPaperId(papers.find((p) => name.includes(p.name.toLowerCase().replace(/[^a-z0-9]/g, '')))?.id ?? '');
    setBusy(true);
    setFiles(check(await moodle.files(id)));
    setBusy(false);
  };
  const bring = async (list: MoodleCourse[]) => {
    const wanted = files!.filter((f) => picked.has(f.id));
    const failed: string[] = [];
    setProblem(null);
    setLeft([]);
    stopped.current = false;
    for (const [done, file] of wanted.entries()) {
      if (stopped.current) break;
      setStep({ at: 'fetching', done, total: wanted.length, name: file.name });
      const got = await moodle.fetch(file.id);
      if (!got.ok) {
        failed.push(`${file.name}. ${PROBLEMS[got.problem]}`);
        // Asking again would only make it worse.
        if (['busy', 'closed', 'signed-out', 'offline'].includes(got.problem)) {
          setStep({ at: 'courses', list });
          check(got);
          return setLeft(failed);
        }
        continue;
      }
      const read = await readDesktopFile(window.uninote!.files, got.value);
      if (read) addFiles(db, store, [read], paperId);
      else failed.push(file.name);
    }
    setStep({ at: 'courses', list });
    setPicked(new Set());
    setLeft(failed);
  };

  const sections = useMemo(() => {
    const found = new Map<string, MoodleFile[]>();
    for (const file of files ?? []) found.set(file.section, [...(found.get(file.section) ?? []), file]);
    return [...found];
  }, [files]);
  const toggle = (ids: readonly string[], on: boolean) => setPicked((was) => {
    const next = new Set(was);
    for (const id of ids) if (on) next.add(id);
    else next.delete(id);
    return next;
  });

  return (
    <Page
      narrow title="Connect Moodle" heading={<h1>Connect Moodle <span className={styles.beta}>Beta</span></h1>}
      detail="Bring files from your university's Moodle into UniNote. This is new, and may not work with every Moodle yet."
    >
      <div className={styles.block} style={{ gap: 'var(--s-5)' }}>
        <div role="alert">{problem && <p className={styles.error}>{problem}</p>}</div>
        {step.at === 'start' && saved !== undefined && (
          <form className={styles.block} onSubmit={(e) => void connect(e)}>
            <TextField label="Address of your Moodle" type="text" inputMode="url" autoComplete="off" spellCheck={false} placeholder="https://moodle.example.ac.nz" value={address} onChange={(e) => setTyped(e.target.value)} />
            <p className={styles.quiet}>
              A separate window opens, where you sign in to Moodle yourself. UniNote cannot see your password, and signs out when you leave this page.
              It only fetches the files you pick. Check that your university allows this.
            </p>
            <div><Button type="submit" variant="primary" disabled={!address.trim() || busy}>{busy ? 'Opening' : 'Open Moodle'}</Button></div>
          </form>
        )}
        {step.at === 'signing-in' && (
          <div className={styles.block} role="status">
            <p>Sign in to {step.site} in the window that just opened. It closes by itself when you are in.</p>
            <div><Button onClick={() => void moodle.close().then(() => setStep({ at: 'start' }))}>Cancel</Button></div>
          </div>
        )}
        {step.at === 'courses' && (
          <>
            {step.list.length ? (
              <Select label="Course" value={course} onChange={(id) => void openCourse(id, step.list)} options={[{ value: '', label: 'Choose a course' }, ...step.list.map((c) => ({ value: c.id, label: c.name }))]} />
            ) : <p>Your Moodle does not list any courses for you.</p>}
            {busy && <Progress label="Looking for files" />}
            {files && !files.length && <p>No files were found in this course. Links and pages do not come over.</p>}
            {files && files.length > 0 && (
              <>
                {sections.map(([section, list]) => (
                  <fieldset key={section} className={styles.pick}>
                    <div className={styles.group}>
                      <h3><legend>{section || 'Files'}</legend></h3>
                      <Button size="sm" variant="quiet" aria-label={`${list.every((f) => picked.has(f.id)) ? 'Pick none' : 'Pick all'} in ${section || 'Files'}`} onClick={() => toggle(list.map((f) => f.id), !list.every((f) => picked.has(f.id)))}>
                        {list.every((f) => picked.has(f.id)) ? 'None' : 'All'}
                      </Button>
                    </div>
                    {list.map((f) => (
                      <label key={f.id}><input type="checkbox" checked={picked.has(f.id)} onChange={(e) => toggle([f.id], e.target.checked)} /><span>{f.name}</span></label>
                    ))}
                  </fieldset>
                ))}
                <Select label={`Which ${one} do they go in?`} value={paperId} onChange={setPaperId} options={[{ value: '', label: `Choose a ${one}` }, ...papers.map((p) => ({ value: p.id, label: p.name }))]} />
                <div>
                  <Button variant="primary" disabled={!picked.size || !paperId} onClick={() => void bring(step.list)}>
                    {picked.size ? `Bring in ${picked.size} ${picked.size === 1 ? 'file' : 'files'}` : 'Bring in files'}
                  </Button>
                </div>
              </>
            )}
            {left.length > 0 && (
              <section className={styles.block}>
                <h2>Did not come over</h2>
                <ul className={styles.problems}>{left.map((l, i) => <li key={i}>{l}</li>)}</ul>
              </section>
            )}
          </>
        )}
        {step.at === 'fetching' && (
          <div className={styles.block}>
            <Progress label={`Fetching ${step.done + 1} of ${step.total}`} value={step.done / step.total} />
            <p className={styles.name}>{step.name}</p>
            <p className={styles.quiet}>One at a time, with a pause in between, so that it is no load on your Moodle.</p>
            <div><Button onClick={() => (stopped.current = true)}>Stop after this one</Button></div>
          </div>
        )}
      </div>
    </Page>
  );
}
