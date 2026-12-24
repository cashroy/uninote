import { type Database, type Item, newId, type QuizQuestion } from '@uninote/core';
import { Button, cx, Dialog, EmptyState, IconAdd, IconButton, IconCheck, IconChecklist, IconDelete, IconEdit, SegmentedControl, TextArea, TextField, useToast } from '@uninote/ui';
import { useId, useState } from 'react';
import { useDb, useLive } from '../../data';
import { MarkdownView } from '../notes/MarkdownView';
import { ItemWindow } from './ItemWindow';
import styles from './make.module.css';
import { SourceLink } from './SourceLink';

/** Changes the questions from what they are at that moment, so an edit elsewhere is not undone. */
const change = (db: Database, quizId: string, edit: (all: QuizQuestion[]) => QuizQuestion[]) =>
  db.write(async (tx) => {
    const quiz = await tx.quizzes.get(quizId);
    if (quiz) await tx.quizzes.update(quizId, { questions: edit(quiz.questions) });
  });

/** Practice questions with their answers, to read through and change. */
export default function QuizPage({ item }: { item: Item }) {
  const db = useDb();
  const toast = useToast();
  const quizId = item.quizId ?? '';
  const quiz = useLive((db) => db.quizzes.get(quizId), [quizId]);
  const [editing, setEditing] = useState<QuizQuestion | 'new' | null>(null);
  if (!quiz) return null;
  const { questions } = quiz;
  const remove = async (q: QuizQuestion, at: number) => {
    await change(db, quizId, (all) => all.filter((x) => x.id !== q.id));
    toast({ text: 'Question deleted', undo: () => change(db, quizId, (all) => all.toSpliced(at, 0, q)) });
  };
  return (
    <ItemWindow item={item} count={`${questions.length} ${questions.length === 1 ? 'question' : 'questions'}`}>
      {questions.length ? (
        <ol className={styles.cards}>
          {questions.map((q, i) => (
            <li key={q.id} className={styles.card}>
              <div className={styles.cardText}>
                <MarkdownView body={q.prompt} className={styles.front} />
                {q.type === 'choice' ? (
                  <ul className={styles.options}>
                    {q.options.map((o) => (
                      <li key={o} className={cx(o === q.answer && styles.right)}>
                        {o === q.answer ? <IconCheck aria-hidden /> : <span aria-hidden />}
                        <MarkdownView body={o} />
                        {o === q.answer && <span className="u-hidden">Right answer</span>}
                      </li>
                    ))}
                  </ul>
                ) : <MarkdownView body={q.answer} />}
                {q.explanation && <MarkdownView body={q.explanation} className={styles.why} />}
                <SourceLink source={q.source} />
              </div>
              <div className={styles.cardEnd}>
                <IconButton icon={IconEdit} label={`Edit question ${i + 1}`} onClick={() => setEditing(q)} />
                <IconButton icon={IconDelete} label={`Delete question ${i + 1}`} onClick={() => void remove(q, i)} />
              </div>
            </li>
          ))}
        </ol>
      ) : <EmptyState icon={IconChecklist} title="No questions here">Add one, with the answer you would want to give.</EmptyState>}
      <div><Button icon={IconAdd} onClick={() => setEditing('new')}>Add a question</Button></div>
      {editing && (
        <EditQuestion
          question={editing === 'new' ? null : editing} onClose={() => setEditing(null)}
          onSave={(q) => change(db, quizId, (all) => (all.some((x) => x.id === q.id) ? all.map((x) => (x.id === q.id ? q : x)) : [...all, q]))}
        />
      )}
    </ItemWindow>
  );
}

const BLANK: QuizQuestion = { id: '', type: 'choice', prompt: '', options: ['', '', '', ''], answer: '', explanation: '', topic: '', source: null };

function EditQuestion({ question, onSave, onClose }: { question: QuizQuestion | null; onSave: (q: QuizQuestion) => Promise<unknown>; onClose: () => void }) {
  const start = question ?? BLANK;
  const id = useId();
  const [type, setType] = useState(start.type);
  const [prompt, setPrompt] = useState(start.prompt);
  const [options, setOptions] = useState(start.options.length ? start.options : BLANK.options);
  const [right, setRight] = useState(Math.max(0, start.options.indexOf(start.answer)));
  const [answer, setAnswer] = useState(start.type === 'short' ? start.answer : '');
  const [explanation, setExplanation] = useState(start.explanation);
  const [error, setError] = useState<{ prompt?: string; options?: string; answer?: string }>({});
  const save = async () => {
    const filled = options.map((o) => o.trim());
    const kept = filled.filter(Boolean);
    const wrong = {
      ...(prompt.trim() ? {} : { prompt: 'Write the question.' }),
      ...(type === 'choice' && (kept.length < 2 || new Set(kept).size < kept.length || !filled[right]) ? { options: 'Give at least two different options, and pick the right one.' } : {}),
      ...(type === 'short' && !answer.trim() ? { answer: 'Write the answer.' } : {}),
    };
    setError(wrong);
    if (Object.keys(wrong).length) return;
    await onSave({ ...start, id: start.id || newId(), type, prompt: prompt.trim(), options: type === 'choice' ? kept : [], answer: type === 'choice' ? filled[right]! : answer.trim(), explanation: explanation.trim() });
    onClose();
  };
  return (
    <Dialog
      open wide onClose={onClose} title={question ? 'Edit question' : 'Add a question'} onSubmit={() => void save()}
      footer={<><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary">Save</Button></>}
    >
      <div className={styles.form}>
        <SegmentedControl label="Kind of question" value={type} onChange={setType} options={[{ value: 'choice', label: 'Multiple choice' }, { value: 'short', label: 'Short answer' }]} />
        <TextArea label="Question" rows={2} value={prompt} data-autofocus onChange={(e) => setPrompt(e.target.value)} error={error.prompt} />
        {type === 'choice' ? (
          <fieldset className={styles.kinds}>
            <legend>Options, with the right one picked</legend>
            {options.map((o, i) => (
              <div key={i} className={styles.optionRow}>
                <input type="radio" name={`${id}-right`} checked={right === i} aria-label={`Option ${i + 1} is right`} onChange={() => setRight(i)} />
                <TextField label={`Option ${i + 1}`} hideLabel value={o} autoComplete="off" onChange={(e) => setOptions(options.with(i, e.target.value))} />
              </div>
            ))}
            <div role="alert">{error.options && <p className="u-field__error">{error.options}</p>}</div>
          </fieldset>
        ) : <TextArea label="Answer" rows={2} value={answer} onChange={(e) => setAnswer(e.target.value)} error={error.answer} />}
        <TextArea label="Why" rows={2} value={explanation} onChange={(e) => setExplanation(e.target.value)} hint="Optional. Shown with the answer." />
      </div>
    </Dialog>
  );
}
