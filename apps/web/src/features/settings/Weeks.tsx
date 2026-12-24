import { isDateString, termMoment } from '@uninote/core';
import { Select, TextField } from '@uninote/ui';
import { useDates, useDb, useLibrary } from '../../data';
import styles from './settings.module.css';
import { setTerm } from './term';

const COUNTS = Array.from({ length: 30 }, (_, i) => ({ value: String(i + 1), label: `${i + 1} ${i ? 'weeks' : 'week'}` }));

export default function Weeks() {
  const db = useDb();
  const { term, today } = useLibrary();
  const { date } = useDates();
  const moment = term && termMoment(term, today);
  const now = !term || !moment
    ? 'Set this and each week gets its number, with the current week first.'
    : moment.state === 'teaching' ? `It is week ${moment.week} now.`
    : moment.state === 'break' ? `It is ${moment.label || 'a break'} now.`
    : moment.state === 'before' ? `Week 1 starts ${date(term.startDate, { weekday: true })}.`
    : 'These weeks have finished. Set a new start date when classes begin again.';
  return (
    <>
      <div className={styles.pair}>
        <TextField
          label="Week 1 starts" type="date" defaultValue={term?.startDate ?? ''} key={term?.startDate ?? 'none'}
          onBlur={(e) => {
            const startDate = e.target.value;
            if (isDateString(startDate) && startDate !== term?.startDate) void setTerm(db, today, { startDate });
          }}
        />
        <Select
          label="Teaching weeks" options={COUNTS} value={String(term?.weekCount ?? 12)}
          onChange={(count) => void setTerm(db, today, { weekCount: Number(count) })}
        />
      </div>
      <p className={`${styles.hint} ${styles.after}`} role="status">{now}</p>
    </>
  );
}
