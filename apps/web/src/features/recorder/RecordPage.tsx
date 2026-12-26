import { type Item, type ItemKind, localDate, type Paper } from '@uninote/core';
import {
  Button, cx, EmptyState, IconAlert, IconBack, IconBeside, IconButton, IconCheck, IconDelete, IconPause, IconPin, IconPlay, IconRecord, IconStop, Select, TextField,
} from '@uninote/ui';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { Loaded } from '../../app/lazy';
import { paths } from '../../app/paths';
import { useDb, useLibrary, useWords } from '../../data';
import { moveItems } from '../papers/items';
import { kindOptions } from '../papers/kinds';
import { useWeekOptions } from '../papers/weeks';
import { clockText } from '../search/place';
import { saveBlob } from '../viewer/download';
import { fileSize } from '../viewer/format';
import { useVisibleHeight } from '../viewer/useVisibleHeight';
import viewer from '../viewer/viewer.module.css';
import { weekOf } from './guess';
import { Level } from './Level';
import { Awake, isPhoneOrTablet, listMics, MB_AN_HOUR } from './microphone';
import RecordAction from './RecordAction';
import styles from './recorder.module.css';
import { bytesOf, offsetsOf } from './sessions';
import { useRecorder } from './useRecorder';
import { lengthText, MIC_WORDS, WHY_WORDS } from './words';

const beside = () => import('../viewer/NotesBeside');
const WIDE = 1100;

/** The recorder: what is going on, how long, and the few things to do about it. Leaving this page changes nothing. */
export default function RecordPage() {
  const { service, phase, session, problem, wanted } = useRecorder();
  const { papers } = useLibrary();
  const navigate = useNavigate();
  const root = useVisibleHeight();
  const [notes, setNotes] = useState(() => innerWidth >= WIDE);
  const [note, setNote] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [empty, setEmpty] = useState(false);
  const paper = papers.find((p) => p.id === (session ?? wanted)?.paperId);

  const back = useCallback(() => {
    if (((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0) void navigate(-1);
    else void navigate(paper ? paths.paper(paper.id) : paths.today, { replace: true });
  }, [navigate, paper]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open], [role=menu]')) return;
      e.preventDefault();
      const typing = (e.target as Element | null)?.closest?.('input, textarea, select, [contenteditable="true"]');
      if (typing) (typing as HTMLElement).blur();
      else back();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [back]);
  // Also when it is stopped from somewhere else, such as another part of this page.
  useEffect(() => service.onFinish((itemId) => (itemId ? void navigate(paths.item({ id: itemId }), { replace: true }) : setEmpty(true))), [service, navigate]);

  const item = session && ({ id: session.itemId, paperId: session.paperId, week: session.week, title: session.title } as Item);
  return (
    <div ref={root} className={viewer.window}>
      <title>{session ? `${session.title} · UniNote` : 'Record · UniNote'}</title>
      <header className={viewer.top}>
        <IconButton icon={IconBack} label={session ? 'Back, and keep recording' : 'Back'} keys="esc" onClick={back} />
        <div className={viewer.name}><h1>{session?.title ?? 'Record a lecture'}</h1><p>{paper?.name}</p></div>
        {session && <IconButton icon={IconBeside} label={notes ? 'Hide notes' : 'Take notes'} aria-pressed={notes} className={cx(notes && viewer.on)} onClick={() => setNotes(!notes)} />}
      </header>
      <div className={cx(viewer.body, notes && session && viewer.withSide)}>
        <div className={viewer.stage}>
          <div className={viewer.scroll}>
            {session ? <Running paper={paper} /> : phase === 'starting' ? <p className={viewer.waiting} role="status">Starting the microphone</p> : problem ? (
              <div className={viewer.middle}>
                <div role="alert">
                  <EmptyState icon={IconAlert} title={MIC_WORDS[problem].title} action={wanted && problem !== 'unsupported' && <Button variant="primary" onClick={() => void service.start(wanted)}>Try again</Button>}>
                    {MIC_WORDS[problem].text}
                  </EmptyState>
                </div>
              </div>
            ) : (
              <div className={viewer.middle}>
                <EmptyState icon={IconRecord} title={empty ? 'Nothing was recorded' : 'Nothing is being recorded'} action={<Button variant="primary" onClick={() => setStarting(true)}>Start recording</Button>}>
                  {empty ? 'It was stopped before there was any sound, so nothing was saved.' : 'A recording goes on while you use the rest of UniNote, and ends up in the paper it belongs to.'}
                </EmptyState>
              </div>
            )}
          </div>
        </div>
        {notes && item && <Loaded load={beside} props={{ item, noteId: note, onNote: setNote, onClose: () => setNotes(false) }} />}
      </div>
      {starting && <RecordAction paperId={null} onClose={() => setStarting(false)} />}
    </div>
  );
}

function Running({ paper }: { paper: Paper | undefined }) {
  const db = useDb();
  const { service, phase, session, seconds, why, problem, unsaved, silent, notSaved, missed } = useRecorder();
  const { papers, terms } = useLibrary();
  const { One } = useWords();
  const weeks = useWeekOptions(paper ?? null, [session?.week ?? null]);
  const [mics, setMics] = useState<{ id: string; label: string }[]>([]);
  const [room, setRoom] = useState<number>();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const look = () => void listMics().then(setMics);
    look();
    navigator.mediaDevices?.addEventListener?.('devicechange', look);
    return () => navigator.mediaDevices?.removeEventListener?.('devicechange', look);
  }, [phase]);
  useEffect(() => {
    // Room for the pieces and the finished file at once.
    const look = () => void navigator.storage?.estimate?.().then(({ quota, usage }) => quota && setRoom((quota - (usage ?? 0)) / (2 * MB_AN_HOUR * 1e6)), () => undefined);
    look();
    const timer = setInterval(look, 60_000);
    return () => clearInterval(timer);
  }, []);
  if (!session) return null;

  const offsets = offsetsOf(session);
  const moveTo = async (paperId: string) => {
    const next = papers.find((p) => p.id === paperId);
    service.edit({ paperId, week: weekOf(terms, next?.termId, localDate()) });
    // Notes taken so far go with it.
    const own = await Promise.all((await db.notes.list({ where: { itemId: session.itemId } })).map((n) => db.items.list({ where: { noteId: n.id } })));
    await moveItems(db, own.flat().map((i) => i.id), { paperId });
  };
  const words = { starting: 'Starting', idle: '', recording: 'Recording', paused: 'Paused', interrupted: notSaved ? 'Not saved yet' : 'Stopped by itself', finishing: 'Saving' }[phase];
  const Icon = phase === 'recording' ? IconRecord : phase === 'paused' ? IconPause : IconAlert;
  const current = mics.find((m) => m.id === service.micId)?.id ?? mics.find((m) => m.id === 'default')?.id ?? mics[0]?.id ?? '';
  const copy = async () => {
    const made = await service.copy().catch(() => null);
    if (!made) return;
    saveBlob(new Blob([made.blob], { type: 'application/octet-stream' }), `${made.title}.${made.ending}`);
    setCopied(true);
  };
  return (
    <div className={styles.recorder}>
      <section className={styles.now} aria-label="Recorder">
        <p className={cx(styles.state, phase === 'recording' && styles.live)} role="status">{phase !== 'finishing' && <Icon />}{words}</p>
        <div role="timer" className={styles.clock}>{clockText(seconds)}</div>
        <Level service={service} on={phase === 'recording'} />
        {unsaved > 0 && (
          <p role="alert" className={styles.alarm}>
            <IconAlert /><span><strong>This device is full.</strong> The last {lengthText(unsaved) === 'under a minute' ? 'few seconds are' : `${lengthText(unsaved)} are`} only in memory. Free some space now, or stop. UniNote keeps trying.</span>
          </p>
        )}
        {silent && <p role="alert" className={styles.alarm}><IconAlert /><span><strong>Nothing is being heard.</strong> Check that the right microphone is chosen and not muted.</span></p>}
        {phase === 'interrupted' && (
          <p role="alert" className={styles.alarm}>
            <IconAlert />
            <span>{notSaved ? 'It could not be saved, most likely because this device is full. Nothing is lost. Free some space and try again, or download a copy.' : `${problem ? `${MIC_WORDS[problem].title}. ` : ''}${why ? WHY_WORDS[why] : ''}`}</span>
          </p>
        )}
        {missed > 0 && phase === 'recording' && (
          <p role="alert" className={styles.alarm}>
            <IconAlert /><span>Recording stopped by itself for {missed < 60 ? `${missed} seconds` : lengthText(missed)}. It is on again.</span>
            <Button size="sm" variant="quiet" onClick={service.clearProblem}>OK</Button>
          </p>
        )}
        <div className={styles.controls}>
          {notSaved ? (
            <>
              <Button size="lg" onClick={() => void copy()}>Download a copy</Button>
              {copied && <Button size="lg" onClick={() => void service.discard()}>Remove it from UniNote</Button>}
              <Button size="lg" variant="primary" onClick={() => void service.stop()}>Try again</Button>
            </>
          ) : phase !== 'finishing' && (
            <>
              {phase === 'recording'
                ? <Button size="lg" icon={IconPause} onClick={service.pause}>Pause</Button>
                : <Button size="lg" icon={IconPlay} onClick={() => void service.resume()}>Carry on</Button>}
              <Button size="lg" icon={IconPin} onClick={() => service.mark()}>Mark this moment</Button>
              <Button size="lg" icon={IconStop} variant="primary" onClick={() => void service.stop()}>Stop and save</Button>
            </>
          )}
        </div>
      </section>

      {session.marks.length > 0 && (
        <section aria-label="Marks" className={styles.marks}>
          <h2>Marks</h2>
          <ul>
            {session.marks.map((m, i) => {
              const at = clockText((offsets[m.segment] ?? 0) + m.seconds);
              const change = (label: string | null) => service.edit({ marks: session.marks.flatMap((x, n) => (n !== i ? [x] : label === null ? [] : [{ ...x, label }])) });
              return (
                <li key={`${m.segment}/${m.seconds}`}>
                  <span className={styles.time}>{at}</span>
                  <TextField label={`What was at ${at}`} hideLabel placeholder="What was it?" maxLength={100} value={m.label} onChange={(e) => change(e.target.value)} />
                  <IconButton icon={IconDelete} label={`Remove the mark at ${at}`} onClick={() => change(null)} />
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section aria-label="Details" className={styles.details}>
        <TextField label="Name" value={session.title} maxLength={200} onChange={(e) => service.edit({ title: e.target.value })} onBlur={() => session.title.trim() || service.edit({ title: 'Lecture' })} />
        <Select label={One} value={session.paperId} options={papers.map((p) => ({ value: p.id, label: p.name }))} onChange={(id) => void moveTo(id)} />
        <div className={styles.two}>
          <Select label="Type" value={session.kind ?? 'lecture'} options={kindOptions([{ type: 'recording' }])} onChange={(k) => service.edit({ kind: k as ItemKind })} />
          <Select label="Week" value={session.week === null ? 'none' : String(session.week)} options={weeks} onChange={(w) => service.edit({ week: w === 'none' ? null : Number(w) })} />
        </div>
        {mics.length > 1 && <Select label="Microphone" value={current} options={mics.map((m) => ({ value: m.id, label: m.label }))} onChange={(id) => void service.useMic(id)} />}
      </section>

      <ul className={styles.facts}>
        <li><IconCheck />Saved on this device every few seconds{bytesOf(session) > 0 && `, ${fileSize(bytesOf(session))} so far`}. An hour is about {MB_AN_HOUR} MB.</li>
        {room !== undefined && room < 4 && <li><IconAlert />There is room here for {room < 0.3 ? 'only a few more minutes' : `about ${Math.max(0.5, Math.floor(room * 2) / 2)} more hours`}.</li>}
        {isPhoneOrTablet() ? (
          <li><IconAlert />Keep UniNote open on the screen. {Awake.possible ? 'The screen stays on by itself. ' : 'Set the screen to stay on in your settings. '}Locking the phone, a call or another app can stop the recording. What you had is kept.</li>
        ) : <li><IconCheck />It carries on while you use other parts of UniNote or other apps. If this computer sleeps, it stops until it wakes.</li>}
      </ul>
    </div>
  );
}
