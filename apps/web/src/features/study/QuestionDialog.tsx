import { newId, type QuizQuestion } from '@uninote/core';
import { Button, Dialog, SegmentedControl, TextArea, TextField } from '@uninote/ui';
import { useId, useState } from 'react';
import form from '../make/make.module.css';
import { Preview } from './CardDialog';
import styles from './study.module.css';

const BLANK: QuizQuestion = { id: '', type: 'choice', prompt: '', options: ['', '', '', ''], answer: '', explanation: '', topic: '', source: null };

/** Changes a question, or adds one. */
export function QuestionDialog({ question, onSave, onClose }: { question: QuizQuestion | null; onSave: (q: QuizQuestion) => Promise<unknown>; onClose: () => void }) {
  const start = question ?? BLANK;
  const id = useId();
  const [type, setType] = useState(start.type);
  const [prompt, setPrompt] = useState(start.prompt);
  const [options, setOptions] = useState(start.options.length ? start.options : BLANK.options);
  const [right, setRight] = useState(Math.max(0, start.options.indexOf(start.answer)));
  const [answer, setAnswer] = useState(start.type === 'short' ? start.answer : '');
  const [explanation, setExplanation] = useState(start.explanation);
  const [topic, setTopic] = useState(start.topic);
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
    await onSave({ ...start, id: start.id || newId(), type, prompt: prompt.trim(), options: type === 'choice' ? kept : [], answer: type === 'choice' ? filled[right]! : answer.trim(), explanation: explanation.trim(), topic: topic.trim() });
    onClose();
  };
  return (
    <Dialog
      open wide onClose={onClose} title={question ? 'Edit question' : 'Add a question'} onSubmit={() => void save()}
      footer={<><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary">Save</Button></>}
    >
      <div className={styles.form}>
        <SegmentedControl label="Kind of question" value={type} onChange={setType} options={[{ value: 'choice', label: 'Multiple choice' }, { value: 'short', label: 'Short answer' }]} />
        <TextArea label="Question" rows={2} value={prompt} data-autofocus onChange={(e) => setPrompt(e.target.value)} error={error.prompt} hint="For maths, use dollar signs: $x^2$" />
        <Preview text={prompt} />
        {type === 'choice' ? (
          <fieldset className={form.kinds}>
            <legend>Options, with the right one picked</legend>
            {options.map((o, i) => (
              <div key={i} className={form.optionRow}>
                <input type="radio" name={`${id}-right`} checked={right === i} aria-label={`Option ${i + 1} is right`} onChange={() => setRight(i)} />
                <TextField label={`Option ${i + 1}`} hideLabel value={o} autoComplete="off" onChange={(e) => setOptions(options.with(i, e.target.value))} />
              </div>
            ))}
            <div role="alert">{error.options && <p className="u-field__error">{error.options}</p>}</div>
          </fieldset>
        ) : <TextArea label="Answer" rows={2} value={answer} onChange={(e) => setAnswer(e.target.value)} error={error.answer} />}
        <TextArea label="Why" rows={2} value={explanation} onChange={(e) => setExplanation(e.target.value)} hint="Optional. Shown with the answer." />
        <TextField label="Topic" value={topic} maxLength={80} autoComplete="off" onChange={(e) => setTopic(e.target.value)} hint="Optional. A word or two, to see what you know by topic." />
      </div>
    </Dialog>
  );
}
