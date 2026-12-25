import { addPaper, PAPER_WORDS, type PaperWord, termStartFrom } from '@uninote/core';
import { Button, IconAlert, IconUpload, SegmentedControl, Select } from '@uninote/ui';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Extra } from '../../app/lazy';
import { usePageTitle } from '../../app/Page';
import { paths } from '../../app/paths';
import { keepStorage } from '../../app/storage';
import { useDb, useFiles, useLibrary } from '../../data';
import { guessWord } from './guess';
import styles from './welcome.module.css';

const WORDS = (Object.keys(PAPER_WORDS) as PaperWord[]).map((value) => ({
  value, label: PAPER_WORDS[value].many[0]!.toUpperCase() + PAPER_WORDS[value].many.slice(1),
}));
const WEEKS = [
  { value: '', label: 'Not sure, or not started' },
  ...Array.from({ length: 16 }, (_, i) => ({ value: String(i + 1), label: `Week ${i + 1}` })),
];
const oldLibrary = () => import('../desktop/WelcomeImport');
const EXAMPLES = ['COMPX101', 'STATS111', 'Intro to Philosophy'];

export default function WelcomePage() {
  const db = useDb();
  const files = useFiles();
  const outline = useRef<HTMLInputElement>(null);
  const { today, settings } = useLibrary();
  const navigate = useNavigate();
  const list = useRef<HTMLOListElement>(null);
  const [word, setWord] = useState<PaperWord>(() => guessWord(navigator.language));
  const [names, setNames] = useState(['', '', '']);
  const [week, setWeek] = useState('');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [next, setNext] = useState<string | null>(null);
  const { one, many } = PAPER_WORDS[word];
  const filled = names.map((n) => n.trim()).filter(Boolean);
  usePageTitle('Welcome');

  // Only leave once the app has seen the new setting. Any sooner, and it would send us straight back here.
  useEffect(() => {
    if (next && settings.welcomed) void navigate(next, { replace: true });
  }, [next, settings.welcomed, navigate]);

  const finish = async (withPapers: boolean) => {
    setSaving(true);
    setFailed(false);
    try {
      // All at once, so closing the window halfway cannot leave half the papers.
      const first = await db.write(async (tx) => {
        await tx.settings.put('paperWord', { value: word });
        await tx.settings.put('welcomed', { value: true });
        if (!withPapers) return null;
        if (week) await tx.terms.create({ startDate: termStartFrom(today, Number(week)) });
        let opened: string | null = null;
        for (const name of filled) {
          const { id } = await addPaper(tx, { name });
          opened ??= id;
        }
        return opened;
      });
      if (first) void keepStorage();
      setNext(first ? paths.paper(first) : paths.today);
    } catch (error) {
      console.error(error);
      setFailed(true);
      setSaving(false);
    }
  };

  const fromOutline = async (file: File) => {
    setSaving(true);
    setFailed(false);
    try {
      const { startFromOutline } = await import('../capture/start');
      setNext(paths.outline({ id: await startFromOutline(db, files, file, { word, week: week ? Number(week) : null, today }) }));
      void keepStorage();
    } catch (error) {
      console.warn(error);
      setFailed(true);
      setSaving(false);
    }
  };

  const signIn = async () => {
    // Nothing else is saved, so that what was chosen here cannot replace what they chose before.
    await db.settings.put('welcomed', { value: true });
    setNext(paths.settings('account'));
  };

  const setName = (index: number, value: string) =>
    setNames((was) => {
      const next = was.with(index, value);
      // There is always an empty line ready for the next one.
      return next.at(-1)?.trim() ? [...next, ''] : next;
    });
  const onKeyDown = (e: KeyboardEvent, index: number) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing || !names[index]?.trim()) return;
    e.preventDefault();
    list.current?.querySelectorAll('input')[index + 1]?.focus();
  };

  return (
    <div className={styles.welcome}>
      <p className={styles.wordmark}>UniNote</p>
      <form
        className={styles.form}
        onSubmit={(e) => {
          e.preventDefault();
          if (filled.length) void finish(true);
        }}
      >
        <div>
          <h1>What are you taking?</h1>
          <p className={styles.lede}>Name your {many} and each one gets its own space. You can change all of this later.</p>
        </div>
        {window.uninote && <Extra load={oldLibrary} />}
        <div className={styles.block}>
          <p className="u-field__label">What do you call them?</p>
          <SegmentedControl wide label="What do you call them?" options={WORDS} value={word} onChange={setWord} />
        </div>
        <div className={styles.block}>
          <p className="u-field__label">Your {many}</p>
          <ol ref={list} className={styles.names}>
            {names.map((name, i) => (
              <li key={i}>
                <input
                  className="u-input" aria-label={`${one[0]!.toUpperCase()}${one.slice(1)} ${i + 1}`} placeholder={EXAMPLES[i] ?? ''} value={name}
                  maxLength={60} autoComplete="off" enterKeyHint="next" onChange={(e) => setName(i, e.target.value)} onKeyDown={(e) => onKeyDown(e, i)}
                />
              </li>
            ))}
          </ol>
          <div>
            <Button variant="quiet" icon={IconUpload} disabled={saving} onClick={() => outline.current?.click()}>Start from an outline</Button>
            <input
              ref={outline} type="file" hidden aria-label="Outline to start from" accept=".pdf,.docx,.txt,.md,.pptx"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void fromOutline(file);
              }}
            />
          </div>
        </div>
        <Select label="Which week of classes is it?" options={WEEKS} value={week} onChange={setWeek} />
        <div role="alert">
          {failed && <p className="u-field__error"><IconAlert />That could not be saved. The device may be full. Free some space and try again.</p>}
        </div>
        <div className={styles.buttons}>
          <Button type="submit" variant="primary" size="lg" disabled={!filled.length || saving}>
            {filled.length ? `Start with ${filled.length} ${filled.length === 1 ? one : many}` : 'Start'}
          </Button>
          <Button variant="quiet" size="lg" disabled={saving} onClick={() => void finish(false)}>Skip for now</Button>
        </div>
        <p className={styles.fine}>No account needed. Everything stays on this device.</p>
        <Button variant="quiet" disabled={saving} onClick={() => void signIn()}>Already use UniNote? Sign in</Button>
      </form>
    </div>
  );
}
