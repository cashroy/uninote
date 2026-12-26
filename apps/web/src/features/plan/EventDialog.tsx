import { type EventRecord, isDateString } from '@uninote/core';
import { Button, Dialog, IconDelete, Select, TextArea, TextField, useToast } from '@uninote/ui';
import { useState } from 'react';
import { useDb, useWords } from '../../data';
import { keepZone, usePlanClock } from './clock';
import styles from './plan.module.css';
import { short, usePaperOptions } from './usePlan';

export function EventDialog({ event, onClose }: { event?: EventRecord; onClose: () => void }) {
  const db = useDb();
  const toast = useToast();
  const { One } = useWords();
  const { today } = usePlanClock();
  const papers = usePaperOptions();
  const [form, setForm] = useState({
    title: event?.title ?? '', paperId: event?.paperId ?? '', startDate: event?.startDate ?? today, endDate: event?.endDate ?? '',
    startTime: event?.startTime ?? '', endTime: event?.endTime ?? '', location: event?.location ?? '', details: event?.details ?? '',
  });
  const [problem, setProblem] = useState<{ field: 'title' | 'start' | 'end'; text: string } | null>(null);
  const set = (field: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [field]: e.target.value });

  const save = async () => {
    const { title, startDate, startTime, location, details } = form;
    const endDate = form.endDate || startDate;
    const endTime = startTime ? form.endTime || null : null;
    if (!title.trim()) return setProblem({ field: 'title', text: 'Say what it is.' });
    if (!isDateString(startDate)) return setProblem({ field: 'start', text: 'Choose a day.' });
    if (endDate < startDate || (endDate === startDate && endTime && endTime < startTime)) return setProblem({ field: 'end', text: 'It ends before it starts.' });
    if (startTime) await keepZone(db);
    const values = { title: title.trim(), paperId: form.paperId || null, startDate, endDate, startTime: startTime || null, endTime, location: location.trim(), details };
    if (event) await db.events.update(event.id, values);
    else await db.events.create(values);
    onClose();
  };
  const errorAt = (field: string) => (problem?.field === field ? problem.text : null);

  return (
    <Dialog
      open onClose={onClose} title={event ? 'Edit event' : 'New event'} onSubmit={() => void save()}
      footer={
        <>
          {event && (
            <Button
              icon={IconDelete} variant="quiet" style={{ marginRight: 'auto' }}
              onClick={() => {
                onClose();
                void db.events.remove(event.id).then(() => toast({ text: `${short(event.title)} deleted`, undo: () => db.events.restore(event.id) }));
              }}
            >
              Delete
            </Button>
          )}
          <Button type="submit" variant="primary">{event ? 'Save' : 'Add event'}</Button>
        </>
      }
    >
      <div className={styles.form}>
        {event?.imported?.missing && <p className={styles.note}>This is not in your calendar any more. It may have been cancelled, so check before you delete it.</p>}
        <TextField label="What is it?" value={form.title} onChange={set('title')} error={errorAt('title')} maxLength={200} autoComplete="off" {...(event ? {} : { 'data-autofocus': true })} />
        <div className={styles.two}>
          <TextField label="Starts" type="date" value={form.startDate} onChange={set('startDate')} error={errorAt('start')} />
          <TextField label="From" type="time" value={form.startTime} onChange={set('startTime')} hint="Leave empty for all day" />
        </div>
        <div className={styles.two}>
          <TextField label="Ends" type="date" value={form.endDate} min={form.startDate} onChange={set('endDate')} error={errorAt('end')} />
          <TextField label="To" type="time" value={form.endTime} onChange={set('endTime')} disabled={!form.startTime} />
        </div>
        <div className={styles.two}>
          <Select label={One} options={papers} value={form.paperId} onChange={(paperId) => setForm({ ...form, paperId })} />
          <TextField label="Place" value={form.location} onChange={set('location')} maxLength={200} autoComplete="off" />
        </div>
        <TextArea label="Notes" value={form.details} onChange={set('details')} maxLength={5000} />
      </div>
    </Dialog>
  );
}
