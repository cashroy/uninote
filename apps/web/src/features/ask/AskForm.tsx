import { Button, Select, TextArea } from '@uninote/ui';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { paths } from '../../app/paths';
import { useDb, useLibrary, useWords } from '../../data';
import styles from './ask.module.css';
import { addQuestion } from './store';

const ALL = 'all';

/** Write a question and choose where to look. */
export function AskForm({ label, paperId = null, primary }: { label: string; paperId?: string | null; primary?: boolean }) {
  const db = useDb();
  const navigate = useNavigate();
  const { papers } = useLibrary();
  const { many } = useWords();
  const [question, setQuestion] = useState('');
  const [where, setWhere] = useState(paperId ?? ALL);
  const ask = async () => {
    if (!question.trim()) return;
    const id = await addQuestion(db, { question, paperId: where === ALL ? null : where, itemId: null });
    setQuestion('');
    void navigate(paths.ask(id));
  };
  return (
    <form
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault();
        void ask();
      }}
    >
      <TextArea
        label={label} rows={2} maxLength={1000} value={question} onChange={(e) => setQuestion(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          void ask();
        }}
      />
      <div className={styles.formEnd}>
        <Select label="Look in" hideLabel value={where} onChange={setWhere} options={[{ value: ALL, label: `All ${many}` }, ...papers.map((p) => ({ value: p.id, label: p.name }))]} />
        <Button type="submit" variant={primary ? 'primary' : 'secondary'} disabled={!question.trim()}>Ask</Button>
      </div>
    </form>
  );
}
