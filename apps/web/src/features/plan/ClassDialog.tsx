import type { ClassRecord } from '@uninote/core';
import { Button, Dialog, IconDelete, Select, TextField, useToast } from '@uninote/ui';
import { useId, useState } from 'react';
import { useDb, useLibrary, useWords } from '../../data';
import { keepZone, usePlanClock, zoneName } from './clock';
import { dayName } from './repeat';
import { formatWeeks, parseWeeks } from './timetable';
import styles from './plan.module.css';
import { usePaperOptions } from './usePlan';

export const CLASS_KINDS: { value: ClassRecord['kind']; label: string }[] = [
  { value: 'lecture', label: 'Lecture' }, { value: 'tutorial', label: 'Tutorial' }, { value: 'lab', label: 'Lab' },
  { value: 'workshop', label: 'Workshop' }, { value: 'other', label: 'Other' },
];
export const className = (slot: Pick<ClassRecord, 'title' | 'kind'>) => slot.title || CLASS_KINDS.find((k) => k.value === slot.kind)!.label.replace('Other', 'Class');

/** A weekly class. A new one can be on several days at once, because lectures often are. */
export function ClassDialog({ slot, onClose }: { slot?: ClassRecord; onClose: () => void }) {
  const db = useDb();
  const toast = useToast();
  const { papers, term, terms } = useLibrary();
  const { One } = useWords();
  const { away, zone } = usePlanClock();
  const options = usePaperOptions();
  const daysId = useId();
  const [form, setForm] = useState({
    kind: slot?.kind ?? ('lecture' as ClassRecord['kind']), paperId: slot?.paperId ?? papers[0]?.id ?? '', title: slot?.title ?? '', days: slot ? [slot.weekday] : [],
    startTime: slot?.startTime ?? '09:00', endTime: slot?.endTime ?? '09:50', location: slot?.location ?? '', weeks: formatWeeks(slot?.weeks ?? null),
  });
  const [problem, setProblem] = useState<{ field: 'days' | 'start' | 'end' | 'weeks'; text: string } | null>(null);
  const errorAt = (field: string) => (problem?.field === field ? problem.text : null);
  const paper = papers.find((p) => p.id === form.paperId);
  const own = terms.find((t) => t.id === (slot ? slot.termId : paper?.termId)) ?? term;

  const save = async () => {
    const weeks = parseWeeks(form.weeks);
    if (!form.days.length) return setProblem({ field: 'days', text: 'Choose at least one day.' });
    if (!form.startTime) return setProblem({ field: 'start', text: 'When does it start?' });
    if (!form.endTime || form.endTime <= form.startTime) return setProblem({ field: 'end', text: 'It has to end after it starts.' });
    if (!weeks) return setProblem({ field: 'weeks', text: 'Write weeks like 1-6, 8.' });
    await keepZone(db);
    const values = {
      kind: form.kind, paperId: form.paperId || null, title: form.title.trim(), startTime: form.startTime, endTime: form.endTime, location: form.location.trim(),
      weeks: weeks === 'every' ? null : weeks, termId: own?.id ?? null,
    };
    if (slot) await db.classes.update(slot.id, { ...values, weekday: form.days[0]! });
    else {
      const made = await db.write(async (tx) => {
        const ids: string[] = [];
        for (const weekday of form.days) ids.push((await tx.classes.create({ ...values, weekday })).id);
        return ids;
      });
      toast({ text: made.length > 1 ? `${made.length} classes added` : 'Class added', undo: () => db.write(async (tx) => { for (const id of made) await tx.classes.remove(id); }) });
    }
    onClose();
  };

  return (
    <Dialog
      open onClose={onClose} title={slot ? 'Edit class' : 'New class'} onSubmit={() => void save()}
      footer={
        <>
          {slot && (
            <Button
              icon={IconDelete} variant="quiet" style={{ marginRight: 'auto' }}
              onClick={() => {
                onClose();
                void db.classes.remove(slot.id).then(() => toast({ text: 'Class deleted', undo: () => db.classes.restore(slot.id) }));
              }}
            >
              Delete
            </Button>
          )}
          <Button type="submit" variant="primary">{slot ? 'Save' : 'Add class'}</Button>
        </>
      }
    >
      <div className={styles.form}>
        <div className={styles.two}>
          <Select label={One} options={options} value={form.paperId} onChange={(paperId) => setForm({ ...form, paperId })} />
          <Select label="Type" options={CLASS_KINDS} value={form.kind} onChange={(kind) => setForm({ ...form, kind })} />
        </div>
        <fieldset className={styles.days} aria-describedby={errorAt('days') ? daysId : undefined}>
          <legend>{slot ? 'Day' : 'Days'}</legend>
          <div>
            {[1, 2, 3, 4, 5, 6, 7].map((day) => (
              <label key={day}>
                <input
                  type={slot ? 'radio' : 'checkbox'} name={daysId} checked={form.days.includes(day)} aria-label={dayName(day)}
                  onChange={() => setForm({ ...form, days: slot ? [day] : form.days.includes(day) ? form.days.filter((d) => d !== day) : [...form.days, day].sort() })}
                />
                <span aria-hidden>{dayName(day).slice(0, 3)}</span>
              </label>
            ))}
          </div>
          <div aria-live="polite">{errorAt('days') && <p id={daysId} className="u-field__error">{errorAt('days')}</p>}</div>
        </fieldset>
        <div className={styles.two}>
          <TextField label="Starts" type="time" value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} error={errorAt('start')} hint={away ? `${zoneName(zone)} time` : undefined} />
          <TextField label="Ends" type="time" value={form.endTime} onChange={(e) => setForm({ ...form, endTime: e.target.value })} error={errorAt('end')} />
        </div>
        <div className={styles.two}>
          <TextField label="Place" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} maxLength={120} autoComplete="off" />
          <TextField
            label="Weeks" value={form.weeks} onChange={(e) => setForm({ ...form, weeks: e.target.value })} error={errorAt('weeks')} placeholder="Every week" autoComplete="off"
            hint={own ? 'Such as 1-6, 8. Never in breaks.' : 'Set which week it is in Settings, so classes stop when the term does.'}
          />
        </div>
        <TextField label="Name (optional)" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={120} autoComplete="off" placeholder={CLASS_KINDS.find((k) => k.value === form.kind)!.label} />
      </div>
    </Dialog>
  );
}
