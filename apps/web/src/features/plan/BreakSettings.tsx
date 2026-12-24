import { addDays, type Break, isDateString, startOfWeek } from '@uninote/core';
import { Button, IconAdd, IconButton, IconDelete, Select, TextField } from '@uninote/ui';
import { useDb, useLibrary } from '../../data';
import styles from './plan.module.css';

const LENGTHS = [1, 2, 3, 4, 5, 6].map((n) => ({ value: String(n), label: n === 1 ? '1 week' : `${n} weeks` }));

/** Weeks off in the middle of the term. They have no classes and no week number. */
export default function BreakSettings() {
  const db = useDb();
  const { term, today } = useLibrary();
  if (!term) return <p className={styles.note}>Set when week 1 starts first, just above.</p>;
  const save = (change: (breaks: Break[]) => Break[]) =>
    void db.terms.update(term.id, (now) => ({ breaks: change(now.breaks).sort((a, b) => (a.startDate < b.startDate ? -1 : 1)) }));
  const edit = (at: number, patch: Partial<Break>) => save((breaks) => breaks.map((b, i) => (i === at ? { ...b, ...patch } : b)));
  return (
    <div className={styles.breaks}>
      <p className={styles.note}>Weeks off are left out when weeks are counted, and have no classes.</p>
      {term.breaks.map((b, i) => (
        <div key={`${b.startDate}-${i}`} className={styles.break} role="group" aria-label={b.label || `Break ${i + 1}`}>
          <TextField label="Name" defaultValue={b.label} maxLength={60} autoComplete="off" onBlur={(e) => e.target.value !== b.label && edit(i, { label: e.target.value.trim() })} />
          <TextField
            label="Week of" type="date" defaultValue={b.startDate}
            onBlur={(e) => isDateString(e.target.value) && startOfWeek(e.target.value) !== b.startDate && edit(i, { startDate: startOfWeek(e.target.value) })}
          />
          <Select label="Length" options={LENGTHS} value={String(b.weeks)} onChange={(weeks) => edit(i, { weeks: Number(weeks) })} />
          <IconButton icon={IconDelete} label={`Remove ${b.label || 'break'}`} onClick={() => save((breaks) => breaks.filter((_, n) => n !== i))} />
        </div>
      ))}
      <div>
        <Button icon={IconAdd} onClick={() => save((breaks) => [...breaks, { label: 'Mid-term break', startDate: addDays(startOfWeek(today), 7), weeks: 1 }])}>Add a break</Button>
      </div>
    </div>
  );
}
