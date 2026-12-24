import { type Task } from '@uninote/core';
import { Button, cx, IconClose, IconNext, PaperDot, useToast } from '@uninote/ui';
import { useMemo, useRef, useState } from 'react';
import { useDb, useLibrary, useWords } from '../../data';
import { keepZone, showSpan, showTime, usePlanClock } from './clock';
import { dateOrder, type Doubt, keyOf, type PartKind, type QuickAdd, readQuickAdd } from './quickAdd';
import { describeRepeat } from './repeat';
import { TaskDialog } from './TaskDialog';
import { addTask, kindLabel, removeTask } from './tasks';
import styles from './plan.module.css';
import { lower, short } from './usePlan';

/** One line in plain words, with what was understood shown underneath before anything is saved. */
export function QuickAddForm({ paperId = null, focusFirst, primary, onAdded }: {
  /** Used when the line names no paper. */
  paperId?: string | null;
  focusFirst?: boolean;
  /** The one filled button on the screen. */
  primary?: boolean;
  onAdded?: (task: Task) => void;
}) {
  const db = useDb();
  const toast = useToast();
  const { papers, term, terms, settings } = useLibrary();
  const { one } = useWords();
  const { today, time, date, relative } = usePlanClock();
  const [text, setText] = useState('');
  const [ignore, setIgnore] = useState<ReadonlySet<string>>(new Set());
  /** Answers to "did you mean the other day?" */
  const [instead, setInstead] = useState<Partial<Pick<QuickAdd, 'dueDate' | 'dueTime'>>>({});
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<QuickAdd | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const usual = papers.find((p) => p.id === paperId);
  const read = useMemo(() => {
    const r = readQuickAdd(text, {
      today, time, papers, ignore, order: dateOrder(settings.dateFormat), term: terms.find((t) => t.id === usual?.termId) ?? term,
    });
    return { ...r, ...instead, paperId: r.paperId ?? (ignore.has('usual') ? null : (usual?.id ?? null)) };
  }, [text, today, time, papers, ignore, settings.dateFormat, term, terms, usual, instead]);
  const paper = papers.find((p) => p.id === read.paperId);
  const typed = text.trim() !== '';

  const clear = () => {
    setText('');
    setIgnore(new Set());
    setInstead({});
    setError(null);
  };
  const save = async () => {
    if (!read.title) {
      setError(typed ? 'Say what it is too, such as “essay”.' : 'Type what you need to do first.');
      input.current?.focus();
      return;
    }
    try {
      const { title, kind, dueDate, dueTime, endTime, repeat, weight } = read;
      if (dueTime) await keepZone(db);
      const task = await addTask(
        db, { title, kind, dueDate, dueTime, paperId: read.paperId, repeat, details: endTime && dueTime ? `From ${showSpan(dueTime, endTime)}` : '' }, weight, term,
      );
      clear();
      input.current?.focus();
      toast({ text: dueDate ? `${short(title)} added for ${lower(relative(dueDate))}` : `${short(title)} added`, undo: async () => void (await removeTask(db, task.id)) });
      onAdded?.(task);
    } catch (reason) {
      console.error(reason);
      setError('It could not be saved. The device may be full. Free some space and try again.');
    }
  };

  const drop = (...kinds: PartKind[]) => () => {
    setIgnore(new Set([...ignore, ...read.parts.filter((p) => kinds.includes(p.kind)).map(keyOf), ...(kinds.includes('paper') ? ['usual'] : [])]));
    setInstead({});
    input.current?.focus();
  };
  const other = (doubt: Doubt) => ('dueDate' in doubt ? date(doubt.dueDate, { weekday: true, year: true }) : showTime(doubt.dueTime));
  const isChosen = (doubt: Doubt) => ('dueDate' in doubt ? instead.dueDate === doubt.dueDate : instead.dueTime === doubt.dueTime);

  return (
    <form
      className={styles.quick}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className={styles.quickLine}>
        <input
          ref={input} className="u-input" type="text" aria-label="Add a task or deadline" placeholder="Essay due Fri 5pm" value={text} maxLength={300} autoComplete="off" enterKeyHint="done"
          aria-invalid={error ? true : undefined} aria-describedby="quick-read" {...(focusFirst ? { 'data-autofocus': true } : {})}
          onChange={(e) => {
            setText(e.target.value);
            setInstead({});
            setError(null);
            if (!e.target.value.trim()) setIgnore(new Set());
          }}
        />
        <Button type="submit" variant={primary ? 'primary' : 'secondary'}>Add</Button>
      </div>
      <div id="quick-read" className={styles.read} role="status">
        {error && <p className="u-field__error">{error}</p>}
        {typed && (
          <>
            <p className={styles.readTitle}><span>{kindLabel(read.kind)}</span> <strong>{read.title || 'No name yet'}</strong></p>
            <ul className={styles.chips}>
              {read.dueDate && <Chip label="Not this date" onDrop={read.parts.some((p) => p.kind === 'date') ? drop('date') : undefined}>{date(read.dueDate, { weekday: true, year: read.dueDate.slice(0, 4) !== today.slice(0, 4) })}</Chip>}
              {read.dueTime && <Chip label="Not this time" onDrop={drop('time')}>{showSpan(read.dueTime, read.endTime)}</Chip>}
              {paper && <Chip label={`Not this ${one}`} onDrop={drop('paper')}><PaperDot colour={paper.colour} />{paper.name}</Chip>}
              {read.weight !== null && <Chip label="Not a weight" onDrop={drop('weight')}>{read.weight}% of the grade</Chip>}
              {read.repeat && <Chip label="Do not repeat" onDrop={drop('repeat')}>{describeRepeat(read.repeat, (d) => date(d))}</Chip>}
            </ul>
            {read.weight !== null && !paper && <p className={styles.note}>Name a {one} too, so the {read.weight}% goes in its grades.</p>}
            {read.doubts.filter((d) => ('dueDate' in d ? read.dueDate : read.dueTime)).map((d) => (
              <p key={d.text} className={styles.note}>
                {d.text}{' '}
                <button
                  type="button" className={styles.swap} aria-pressed={isChosen(d)}
                  onClick={() => {
                    if (isChosen(d)) setInstead({});
                    else setInstead('dueDate' in d ? { ...instead, dueDate: d.dueDate } : { ...instead, dueTime: d.dueTime });
                    input.current?.focus();
                  }}
                >
                  {isChosen(d) ? 'Change it back' : `Use ${other(d)}`}
                </button>
              </p>
            ))}
            {read.notices.map((n) => <p key={n} className={styles.note}>{n}</p>)}
            <button type="button" className={cx('u-button u-button--quiet u-button--sm', styles.more)} onClick={() => setEditing(read)}>
              More details<IconNext />
            </button>
          </>
        )}
      </div>
      {editing && (
        <TaskDialog
          start={editing} onClose={() => setEditing(null)}
          onSaved={(task) => {
            clear();
            onAdded?.(task);
          }}
        />
      )}
    </form>
  );
}

function Chip({ children, label, onDrop }: { children: React.ReactNode; label: string; onDrop?: (() => void) | undefined }) {
  return (
    <li className={styles.chip}>
      {children}
      {onDrop && <button type="button" aria-label={label} title={label} onClick={onDrop}><IconClose /></button>}
    </li>
  );
}
