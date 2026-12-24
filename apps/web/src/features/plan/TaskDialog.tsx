import { type DateString, isDateString, type Repeat, type Task, type TaskKind } from '@uninote/core';
import { Button, Dialog, IconDelete, Select, TextArea, TextField, useToast } from '@uninote/ui';
import { useState } from 'react';
import { useDb, useLibrary, useWords } from '../../data';
import { keepZone, showSpan, showTime, usePlanClock, zoneName } from './clock';
import type { QuickAdd } from './quickAdd';
import { anchored, describeRepeat, firstDate } from './repeat';
import { addTask, changeTask, KINDS, removeTask } from './tasks';
import styles from './plan.module.css';
import { lower, short, usePaperOptions, useTaskActions } from './usePlan';

const PRESETS: { id: string; label: string; repeat: Pick<Repeat, 'every' | 'interval' | 'days'> | null }[] = [
  { id: 'none', label: 'Does not repeat', repeat: null },
  { id: 'day', label: 'Every day', repeat: { every: 'day', interval: 1, days: [] } },
  { id: 'weekday', label: 'Every weekday', repeat: { every: 'week', interval: 1, days: [1, 2, 3, 4, 5] } },
  { id: 'week', label: 'Every week', repeat: { every: 'week', interval: 1, days: [] } },
  { id: 'fortnight', label: 'Every 2 weeks', repeat: { every: 'week', interval: 2, days: [] } },
  { id: 'month', label: 'Every month', repeat: { every: 'month', interval: 1, days: [], } },
];

/** Every detail of a task: a new one with some of it filled in, or one that is there already. */
export function TaskDialog({ task, start, weight = null, onClose, onSaved }: {
  task?: Task;
  start?: Partial<QuickAdd>;
  weight?: number | null;
  onClose: () => void;
  onSaved?: (task: Task) => void;
}) {
  const db = useDb();
  const toast = useToast();
  const { term } = useLibrary();
  const { one, One } = useWords();
  const { today, date, relative, away, zone } = usePlanClock();
  const { remove } = useTaskActions();
  const papers = usePaperOptions();
  const from = task ?? start;
  const [title, setTitle] = useState(from?.title ?? '');
  const [kind, setKind] = useState<TaskKind>(from?.kind ?? 'todo');
  const [paperId, setPaperId] = useState(from?.paperId ?? '');
  const [dueDate, setDueDate] = useState(from?.dueDate ?? '');
  const [dueTime, setDueTime] = useState(from?.dueTime ?? '');
  const [percent, setPercent] = useState(String((task ? weight : start?.weight) ?? ''));
  const [details, setDetails] = useState(task?.details ?? (start?.endTime && start.dueTime ? `From ${showSpan(start.dueTime, start.endTime)}` : ''));
  const [repeat, setRepeat] = useState<Repeat | null>(from?.repeat ?? null);
  const [preset, setPreset] = useState(from?.repeat ? 'as-is' : 'none');
  const [problem, setProblem] = useState<{ field: 'title' | 'weight' | 'date' | 'save'; text: string } | null>(null);
  const isDate = isDateString(dueDate);

  // What the calendar says, where the student has something else.
  const theirs = task?.imported?.fields;
  const differs = theirs && (theirs.dueDate !== (dueDate || null) || theirs.dueTime !== (dueTime || null));

  const save = async () => {
    const share = percent.trim() ? Number(percent.replace(',', '.').replace('%', '')) : null;
    if (!title.trim()) return setProblem({ field: 'title', text: 'Say what it is.' });
    if (share !== null && !(share > 0 && share <= 100)) return setProblem({ field: 'weight', text: 'Use a number from 1 to 100.' });
    if (repeat && !isDate) return setProblem({ field: 'date', text: 'Something that repeats needs a first date.' });
    try {
      if (dueTime) await keepZone(db);
      const first = repeat ? firstDate(repeat, dueDate) : dueDate;
      const values = {
        title: title.trim(), kind, paperId: paperId || null, dueDate: isDate ? (first as DateString) : null, dueTime: isDate && dueTime ? dueTime : null,
        details, repeat: repeat && anchored(repeat, first),
      };
      const saved = task ? await changeTask(db, task.id, values, paperId ? share : null, term) : await addTask(db, values, share, term);
      if (!task) {
        toast({ text: saved.dueDate ? `${short(saved.title)} added for ${lower(relative(saved.dueDate))}` : `${short(saved.title)} added`, undo: async () => void (await removeTask(db, saved.id)) });
      }
      onClose();
      onSaved?.(saved);
    } catch (reason) {
      console.error(reason);
      setProblem({ field: 'save', text: 'It could not be saved. The device may be full. Free some space and try again.' });
    }
  };
  const errorAt = (field: string) => (problem?.field === field ? problem.text : null);

  return (
    <Dialog
      open onClose={onClose} title={task ? 'Edit task' : 'New task'} onSubmit={() => void save()}
      footer={
        <>
          {task && (
            <Button
              icon={IconDelete} variant="quiet" style={{ marginRight: 'auto' }}
              onClick={() => {
                onClose();
                void remove(task);
              }}
            >
              Delete
            </Button>
          )}
          <Button type="submit" variant="primary">{task ? 'Save' : 'Add task'}</Button>
        </>
      }
    >
      <div className={styles.form}>
        <TextField label="What is it?" value={title} onChange={(e) => setTitle(e.target.value)} error={errorAt('title')} maxLength={200} autoComplete="off" {...(task ? {} : { 'data-autofocus': true })} />
        <div className={styles.two}>
          <Select label="Type" options={KINDS} value={kind} onChange={setKind} />
          <Select label={One} options={papers} value={paperId} onChange={setPaperId} />
        </div>
        <div className={styles.two}>
          <TextField label="Due date" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} error={errorAt('date')} min="2000-01-01" max="2199-12-31" />
          <TextField label="Time" type="time" value={dueTime} onChange={(e) => setDueTime(e.target.value)} disabled={!isDate} hint={away ? `${zoneName(zone)} time` : undefined} />
        </div>
        {task?.imported?.missing && <p className={styles.note}>This is not in your calendar any more. It may have been cancelled, so check before you delete it.</p>}
        {differs && theirs.dueDate && (
          <p className={styles.note}>
            Your calendar says {date(theirs.dueDate, { weekday: true })}{theirs.dueTime && `, ${showTime(theirs.dueTime)}`}.{' '}
            <button
              type="button" className={styles.swap}
              onClick={() => {
                setDueDate(theirs.dueDate!);
                setDueTime(theirs.dueTime ?? '');
              }}
            >
              Use that
            </button>
          </p>
        )}
        <div className={styles.two}>
          <TextField
            label="Weight (%)" inputMode="decimal" value={percent} onChange={(e) => setPercent(e.target.value)} error={errorAt('weight')} disabled={!paperId}
            hint={paperId ? 'Also shown in Grades' : `Choose a ${one} first`} autoComplete="off"
          />
          <Select
            label="Repeat" value={preset}
            options={[...(preset === 'as-is' && repeat ? [{ value: 'as-is', label: describeRepeat({ ...repeat, until: null }, (d) => d) }] : []), ...PRESETS.map((p) => ({ value: p.id, label: p.label }))]}
            onChange={(id) => {
              const chosen = PRESETS.find((p) => p.id === id);
              if (!chosen) return;
              setPreset(id);
              setRepeat(chosen.repeat && { ...chosen.repeat, monthDay: null, until: repeat?.until ?? null });
              if (chosen.repeat && !isDate) setDueDate(today);
            }}
          />
        </div>
        {repeat && (
          <TextField
            label="Repeat until (optional)" type="date" value={repeat.until ?? ''} min={dueDate || today}
            onChange={(e) => setRepeat({ ...repeat, until: isDateString(e.target.value) ? e.target.value : null })}
            hint="The next one appears when you tick this one."
          />
        )}
        <TextArea label="Notes" value={details} onChange={(e) => setDetails(e.target.value)} maxLength={5000} />
        {errorAt('save') && <p role="alert" className="u-field__error">{errorAt('save')}</p>}
      </div>
    </Dialog>
  );
}
