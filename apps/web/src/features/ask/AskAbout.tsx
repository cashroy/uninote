import type { Item } from '@uninote/core';
import { Button, Dialog, TextArea } from '@uninote/ui';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { paths } from '../../app/paths';
import { useDb } from '../../data';
import { addQuestion } from './store';

/** A question about one document. */
export default function AskAbout({ item, onClose }: { item: Item; onClose: () => void }) {
  const db = useDb();
  const navigate = useNavigate();
  const [question, setQuestion] = useState('');
  const [missing, setMissing] = useState(false);
  const ask = async () => {
    if (!question.trim()) return setMissing(true);
    const id = await addQuestion(db, { question, paperId: item.paperId, itemId: item.id });
    onClose();
    void navigate(paths.ask(id));
  };
  return (
    <Dialog
      open onClose={onClose} title={`Ask about ${item.title}`} onSubmit={() => void ask()}
      footer={<><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary">Ask</Button></>}
    >
      <TextArea
        label="Your question" rows={3} maxLength={1000} value={question} data-autofocus error={missing && !question.trim() ? 'Write a question first.' : null}
        onChange={(e) => setQuestion(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          void ask();
        }}
      />
    </Dialog>
  );
}
