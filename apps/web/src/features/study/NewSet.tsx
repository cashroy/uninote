import type { Item } from '@uninote/core';
import { Button, Dialog, Select, TextField } from '@uninote/ui';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { paths } from '../../app/paths';
import { keepStorage } from '../../app/storage';
import { useCurrentWeek, useDb, useLibrary, useLive } from '../../data';
import { addItem } from '../papers/items';
import { PickPaper } from '../papers/PickPaper';
import { QuickCards } from './QuickCards';
import { readQuickCards } from './readCards';
import { byWeek, isDocument } from './sets';
import styles from './study.module.css';

interface Props {
  kind: 'cards' | 'questions';
  paperId: string | null;
  /** The document it is about, when that is known. */
  about?: Item;
  onClose: () => void;
}

/** Starts a set of cards or questions by hand. */
export function NewSet({ paperId, ...rest }: Props) {
  const { papers } = useLibrary();
  // An archived paper has its own tab, and is not in the list.
  const [picked, setPicked] = useState(paperId);
  if (!picked || (!paperId && !papers.length)) return <PickPaper title={rest.kind === 'cards' ? 'Cards for which one?' : 'Questions for which one?'} onClose={rest.onClose} onPick={(p) => setPicked(p.id)} />;
  return <Form paperId={picked} {...rest} />;
}

function Form({ kind, paperId, about, onClose }: Props & { paperId: string }) {
  const db = useDb();
  const navigate = useNavigate();
  const found = useLive(async (db) => ({ paper: await db.papers.get(paperId), items: await db.items.list({ where: { paperId } }) }), [paperId]);
  const week = useCurrentWeek(found?.paper ?? { termId: null });
  const [itemId, setItemId] = useState(about?.id ?? '');
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  if (!found) return null;
  const read = readQuickCards(text);
  const documents = found.items.filter(isDocument).sort(byWeek);
  const item = documents.find((i) => i.id === itemId);
  const usual = `${kind === 'cards' ? 'Flashcards' : 'Practice questions'}${item ? `: ${item.title}` : ''}`;
  const save = async () => {
    if (text.trim() && !read.cards.length) return setProblem('There is no card here yet. Put :: between the front and the back.');
    try {
      const title = (name.trim() || usual).slice(0, 200);
      const sources = item ? [{ itemId: item.id, page: null }] : [];
      const id = await db.write(async (tx) => {
        const place = { paperId, title, week: item ? item.week : week };
        if (kind === 'questions') {
          const quiz = await tx.quizzes.create({ paperId, title, sources });
          return (await addItem(tx, { ...place, type: 'quiz', quizId: quiz.id })).id;
        }
        const deck = await tx.decks.create({ paperId, title, sources });
        for (const [position, card] of read.cards.entries()) await tx.cards.create({ deckId: deck.id, position, ...card });
        return (await addItem(tx, { ...place, type: 'deck', deckId: deck.id })).id;
      });
      void keepStorage();
      onClose();
      void navigate(paths.item({ id }));
    } catch (error) {
      console.error(error);
      setProblem('It could not be saved. The device may be full. Free some space and try again.');
    }
  };
  return (
    <Dialog
      open wide={kind === 'cards'} onClose={onClose} title={kind === 'cards' ? 'New flashcards' : 'New questions'} onSubmit={() => void save()}
      footer={<><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary">{read.cards.length ? `Save ${read.cards.length} ${read.cards.length === 1 ? 'card' : 'cards'}` : 'Continue'}</Button></>}
    >
      <div className={styles.form}>
        <TextField label="Name" value={name} placeholder={usual} maxLength={200} autoComplete="off" onChange={(e) => setName(e.target.value)} {...(kind === 'cards' ? {} : { 'data-autofocus': true })} />
        {documents.length > 0 && (
          <Select
            label="About (optional)" value={itemId} onChange={setItemId} hint="Then it counts toward what you know of that one, and toward tests that cover it."
            options={[{ value: '', label: 'Nothing in particular' }, ...documents.map((i) => ({ value: i.id, label: `${i.week ? `Week ${i.week}: ` : ''}${i.title}` }))]}
          />
        )}
        {kind === 'cards'
          ? <QuickCards text={text} onChange={(t) => (setText(t), setProblem(null))} read={read} error={problem} startHere optional />
          : problem && <p role="alert" className="u-field__error">{problem}</p>}
      </div>
    </Dialog>
  );
}
