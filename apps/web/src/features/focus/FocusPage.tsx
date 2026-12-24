import { addDays, type FocusSession, startOfWeek, zonedParts } from '@uninote/core';
import { Button, IconButton, IconDelete, IconPause, IconPlay, ListRow, PaperDot, Progress, SegmentedControl, Select, TextField, useToast } from '@uninote/ui';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Page } from '../../app/Page';
import { useDb, useLibrary, useWords } from '../../data';
import { showTime, usePlanClock } from '../plan/clock';
import { byDue } from '../plan/tasks';
import { type Plan, usePaperOptions, usePlan, useTaskActions } from '../plan/usePlan';
import styles from './focus.module.css';
import { readySound, setSound, wantsSound } from './sound';
import { clockFace, elapsed, endsAt, left } from './timer';
import { useFocus } from './useFocus';

const LENGTHS = [{ value: '25', label: '25 min' }, { value: '50', label: '50 min' }, { value: 'other', label: 'Other' }] as const;

export default function FocusPage() {
  const plan = usePlan();
  const { timer } = useFocus();
  if (!plan || timer === undefined) return <Page narrow title="Focus" />;
  return (
    <Page narrow title="Focus" detail={timer ? undefined : 'Time one thing, without the rest.'}>
      {timer ? <Running plan={plan} /> : <Setup plan={plan} />}
      <Past plan={plan} />
    </Page>
  );
}

function Setup({ plan }: { plan: Plan }) {
  const { service, finished } = useFocus();
  const { One } = useWords();
  const { toggle } = useTaskActions();
  const papers = usePaperOptions();
  const [query] = useSearchParams();
  const asked = plan.tasks.find((t) => t.id === (query.get('task') ?? finished?.taskId));
  const [paperId, setPaperId] = useState(asked?.paperId ?? finished?.paperId ?? '');
  const [taskId, setTaskId] = useState(asked && !asked.doneAt ? asked.id : '');
  const [length, setLength] = useState<(typeof LENGTHS)[number]['value']>('25');
  const [other, setOther] = useState('40');
  const [error, setError] = useState<string | null>(null);
  const [sound, chooseSound] = useState(wantsSound);
  const open = plan.tasks.filter((t) => !t.doneAt && (!paperId || t.paperId === paperId)).sort(byDue);
  const worked = plan.tasks.find((t) => t.id === finished?.taskId);

  const start = () => {
    const minutes = Number(length === 'other' ? other : length);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 240) return setError('Use whole minutes, from 1 to 240.');
    readySound();
    void service.start({ minutes, paperId: paperId || null, taskId: taskId || null });
  };
  return (
    <>
      {finished && (
        <div className={styles.done} role="status">
          <h2>{finished.kind === 'focus' ? `${finished.minutes} ${finished.minutes === 1 ? 'minute' : 'minutes'} done` : 'Break over'}</h2>
          {finished.kind === 'focus' && (
            <div className={styles.buttons}>
              {worked && !worked.doneAt && <Button onClick={() => void toggle(worked).then(() => setTaskId(''))}>Tick off {worked.title.length > 30 ? 'the task' : worked.title}</Button>}
              <Button onClick={() => void service.start({ kind: 'break', minutes: finished.minutes >= 45 ? 10 : 5, paperId: null, taskId: null })}>Take a {finished.minutes >= 45 ? 10 : 5} min break</Button>
            </div>
          )}
        </div>
      )}
      <form
        className={styles.setup}
        onSubmit={(e) => {
          e.preventDefault();
          start();
        }}
      >
        <div className={styles.two}>
          <Select
            label={One} options={papers} value={paperId}
            onChange={(id) => {
              setPaperId(id);
              if (id && plan.tasks.find((t) => t.id === taskId)?.paperId !== id) setTaskId('');
            }}
          />
          <Select
            label="Task (optional)" options={[{ value: '', label: 'No task' }, ...open.map((t) => ({ value: t.id, label: t.title }))]} value={taskId}
            onChange={(id) => {
              setTaskId(id);
              const own = plan.tasks.find((t) => t.id === id)?.paperId;
              if (own) setPaperId(own);
            }}
          />
        </div>
        <div className={styles.length}>
          <SegmentedControl label="How long" options={LENGTHS} value={length} onChange={setLength} />
          {length === 'other' && (
            <div className={styles.custom}>
              <TextField label="Minutes" hideLabel inputMode="numeric" value={other} onChange={(e) => (setOther(e.target.value.trim()), setError(null))} maxLength={3} />
            </div>
          )}
        </div>
        {error && <p role="alert" className="u-field__error">{error}</p>}
        <label className={styles.sound}>
          <input
            type="checkbox" checked={sound}
            onChange={(e) => {
              chooseSound(e.target.checked);
              setSound(e.target.checked);
            }}
          />
          Play a sound at the end
        </label>
        <div><Button type="submit" size="lg" variant="primary">Start</Button></div>
        <p className={styles.quiet}>The time stays right if this device sleeps or you close UniNote. A phone may only play the sound while UniNote is open on screen.</p>
      </form>
    </>
  );
}

function Running({ plan }: { plan: Plan }) {
  const { service, timer, now } = useFocus();
  const { zone } = usePlanClock();
  const toast = useToast();
  if (!timer) return null;
  const paper = plan.paperOf(timer.paperId);
  const task = plan.tasks.find((t) => t.id === timer.taskId);
  const isBreak = timer.kind === 'break';
  return (
    <section className={styles.running} aria-label={isBreak ? 'Break' : 'Focus session'}>
      {(isBreak || task || paper) && <p className={styles.what}>{isBreak ? 'Break' : (task?.title ?? paper?.name)}</p>}
      <div role="timer" className={styles.face}>{clockFace(left(timer, now))}</div>
      <Progress hideLabel label={isBreak ? 'Break' : 'Session'} value={elapsed(timer, now) / (timer.minutes * 60_000)} />
      <p className={styles.quiet} role="status">{timer.pausedAt ? 'Paused' : `Ends at ${showTime(zonedParts(endsAt(timer), zone).time)}`}</p>
      <div className={styles.buttons}>
        {timer.pausedAt
          ? <Button icon={IconPlay} size="lg" variant="primary" onClick={() => void service.resume()}>Carry on</Button>
          : <Button icon={IconPause} size="lg" onClick={() => void service.pause()}>Pause</Button>}
        <Button
          size="lg" variant="quiet"
          onClick={() => void service.stop().then((minutes) => !isBreak && !minutes && toast({ text: 'Under a minute, so it was not saved' }))}
        >
          {isBreak ? 'End the break' : 'Finish now'}
        </Button>
      </div>
    </section>
  );
}

const total = (list: readonly FocusSession[]) => list.reduce((sum, s) => sum + s.minutes, 0);
export const showMinutes = (minutes: number) => (minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`);

function Past({ plan }: { plan: Plan }) {
  const db = useDb();
  const toast = useToast();
  const clock = usePlanClock(60_000);
  const { papers } = useLibrary();
  const sessions = plan.sessions.map((s) => ({ ...s, date: zonedParts(s.startedAt, clock.zone).date })).sort((a, b) => b.startedAt - a.startedAt);
  if (!sessions.length) return null;
  const week = sessions.filter((s) => s.date >= startOfWeek(clock.today) && s.date <= addDays(startOfWeek(clock.today), 6));
  const perPaper = papers.map((p) => ({ paper: p, minutes: total(week.filter((s) => s.paperId === p.id)) })).filter((p) => p.minutes);
  return (
    <section className={styles.past}>
      <h2>Time so far</h2>
      <p>Today {showMinutes(total(sessions.filter((s) => s.date === clock.today)))}, this week {showMinutes(total(week))}</p>
      {perPaper.length > 0 && <p className={styles.quiet}>This week: {perPaper.map((p) => `${p.paper.name} ${showMinutes(p.minutes)}`).join(', ')}</p>}
      <ul>
        {sessions.slice(0, 8).map((s) => {
          const paper = plan.paperOf(s.paperId);
          const title = plan.tasks.find((t) => t.id === s.taskId)?.title ?? paper?.name ?? 'Focus';
          return (
            <li key={s.id}>
              <ListRow
                title={title} detail={`${clock.relative(s.date)}, ${showTime(zonedParts(s.startedAt, clock.zone).time)}`} lead={<PaperDot colour={paper?.colour ?? 'slate'} />}
                trail={
                  <>
                    {showMinutes(s.minutes)}
                    <IconButton
                      icon={IconDelete} label={`Delete ${title}, ${showMinutes(s.minutes)}`}
                      onClick={() => void db.focusSessions.remove(s.id).then(() => toast({ text: 'Session deleted', undo: () => db.focusSessions.restore(s.id) }))}
                    />
                  </>
                }
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
