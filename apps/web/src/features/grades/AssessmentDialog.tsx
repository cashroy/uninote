import type { Assessment, Task } from '@uninote/core';
import { Button, Dialog, IconDelete, TextField, useToast } from '@uninote/ui';
import { useState } from 'react';
import { useDb } from '../../data';
import styles from './grades.module.css';

const read = (text: string) => (text.trim() ? Number(text.trim().replace(',', '.').replace(/%$/, '')) : null);

export function AssessmentDialog({ paperId, work, from, onClose }: { paperId: string; work?: Assessment; from?: Task; onClose: () => void }) {
  const db = useDb();
  const toast = useToast();
  const [form, setForm] = useState({
    title: work?.title ?? from?.title ?? '', weight: work ? String(work.weight) : '', score: String(work?.score ?? ''), outOf: String(work?.outOf ?? 100),
  });
  const [problem, setProblem] = useState<{ field: keyof typeof form; text: string } | null>(null);
  const set = (field: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [field]: e.target.value });
  const errorAt = (field: string) => (problem?.field === field ? problem.text : null);

  const save = async () => {
    const [weight, score, outOf] = [read(form.weight), read(form.score), read(form.outOf)];
    if (!form.title.trim()) return setProblem({ field: 'title', text: 'Say what it is.' });
    if (weight === null || !(weight >= 0 && weight <= 100)) return setProblem({ field: 'weight', text: 'Use a number from 0 to 100.' });
    if (outOf === null || !(outOf > 0 && outOf <= 100_000)) return setProblem({ field: 'outOf', text: 'Use a number above 0.' });
    if (score !== null && !(score >= 0)) return setProblem({ field: 'score', text: 'Use a number, or leave it empty.' });
    if (score !== null && score > outOf * 2) return setProblem({ field: 'score', text: `That is far more than ${outOf}. Check both numbers.` });
    const values = { title: form.title.trim(), weight, score, outOf };
    if (work) await db.assessments.update(work.id, values);
    else await db.assessments.create({ ...values, paperId, taskId: from?.id ?? null });
    onClose();
  };
  return (
    <Dialog
      open onClose={onClose} title={work ? 'Edit assessment' : 'New assessment'} onSubmit={() => void save()}
      footer={
        <>
          {work && (
            <Button
              icon={IconDelete} variant="quiet" style={{ marginRight: 'auto' }}
              onClick={() => {
                onClose();
                void db.assessments.remove(work.id).then(() => toast({ text: `${work.title} deleted from your grades`, undo: () => db.assessments.restore(work.id) }));
              }}
            >
              Delete
            </Button>
          )}
          <Button type="submit" variant="primary">{work ? 'Save' : 'Add'}</Button>
        </>
      }
    >
      <div className={styles.form}>
        <TextField label="What is it?" placeholder="Exam" value={form.title} onChange={set('title')} error={errorAt('title')} maxLength={200} autoComplete="off" {...(work || from ? {} : { 'data-autofocus': true })} />
        <TextField label="Weight (%)" hint="How much of the final grade it is worth." inputMode="decimal" value={form.weight} onChange={set('weight')} error={errorAt('weight')} autoComplete="off" {...(from ? { 'data-autofocus': true } : {})} />
        <div className={styles.two}>
          <TextField label="Your mark" hint="Empty until you have it." inputMode="decimal" value={form.score} onChange={set('score')} error={errorAt('score')} autoComplete="off" {...(work ? { 'data-autofocus': true } : {})} />
          <TextField label="Out of" inputMode="decimal" value={form.outOf} onChange={set('outOf')} error={errorAt('outOf')} autoComplete="off" />
        </div>
      </div>
    </Dialog>
  );
}
