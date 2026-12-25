import { type Card, deviceZone, type Item, localDate } from '@uninote/core';
import { newCardsLeft } from '@uninote/core/study';
import { Button, buttonClass, EmptyState, IconAdd, IconButton, IconDelete, IconEdit, IconLayers, useToast } from '@uninote/ui';
import { useState } from 'react';
import { Link } from 'react-router';
import { paths } from '../../app/paths';
import { useDates, useDb, useLibrary, useLive } from '../../data';
import { ItemWindow } from '../make/ItemWindow';
import list from '../make/make.module.css';
import { SourceLink } from '../make/SourceLink';
import { MarkdownView } from '../notes/MarkdownView';
import { lower } from '../plan/usePlan';
import { CardDialog, ManyCardsDialog } from './CardDialog';
import styles from './study.module.css';
import { dueIn, plural } from './useStudy';

/** One deck: study it, read it through and change it. */
export default function DeckView({ item }: { item: Item }) {
  const db = useDb();
  const toast = useToast();
  const { settings, today } = useLibrary();
  const deckId = item.deckId ?? '';
  const found = useLive(async (db) => ({
    cards: (await db.cards.list({ where: { deckId } })).sort((a, b) => a.position - b.position || a.createdAt - b.createdAt),
    freshLeft: await newCardsLeft(db, settings.newCardsPerDay, Date.now(), deviceZone()),
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `today` is there to count again on a new day.
  }), [deckId, settings.newCardsPerDay, today]);
  const [editing, setEditing] = useState<Card | 'new' | 'many' | null>(null);
  if (!found) return null;
  const { cards, freshLeft } = found;
  const next = (cards.at(-1)?.position ?? -1) + 1;
  return (
    <ItemWindow item={item} count={plural(cards.length, 'card')}>
      {cards.length ? (
        <>
          <DeckTop cards={cards} deckId={deckId} freshLeft={freshLeft} />
          <ol className={list.cards}>
            {cards.map((c, i) => (
              <li key={c.id} className={list.card}>
                <div className={list.cardText}>
                  <MarkdownView body={c.front} className={list.front} />
                  <MarkdownView body={c.back} />
                  <SourceLink source={c.source} />
                </div>
                <div className={list.cardEnd}>
                  <IconButton icon={IconEdit} label={`Edit card ${i + 1}`} onClick={() => setEditing(c)} />
                  <IconButton icon={IconDelete} label={`Delete card ${i + 1}`} onClick={() => void db.cards.remove(c.id).then(() => toast({ text: 'Card deleted', undo: () => db.cards.restore(c.id) }))} />
                </div>
              </li>
            ))}
          </ol>
        </>
      ) : <EmptyState icon={IconLayers} title="No cards here">Add one, with a question on the front and its answer on the back.</EmptyState>}
      <div className={cards.length ? styles.buttons : styles.middleButtons}>
        <Button icon={IconAdd} onClick={() => setEditing('new')}>Add a card</Button>
        <Button onClick={() => setEditing('many')}>Add many</Button>
      </div>
      {editing === 'many' ? <ManyCardsDialog deckId={deckId} position={next} onClose={() => setEditing(null)} />
        : editing && <CardDialog card={editing === 'new' ? null : editing} deckId={deckId} position={next} onClose={() => setEditing(null)} />}
    </ItemWindow>
  );
}

function DeckTop({ cards, deckId, freshLeft }: { cards: Card[]; deckId: string; freshLeft: number }) {
  const { relative } = useDates();
  const { due, fresh, unseen } = dueIn(cards, freshLeft);
  const dates = cards.flatMap((c) => (c.dueAt === null ? [] : [c.dueAt]));
  const soonest = dates.length ? lower(relative(localDate(new Date(Math.min(...dates))))) : null;
  return (
    <section className={styles.panel} aria-label="Study these cards">
      <p className={styles.big}>{due + fresh ? `${plural(due + fresh, 'card')} to go over` : 'Nothing is due'}</p>
      <p className={styles.quiet}>{due + fresh ? dueDetail(due, fresh, unseen) : soonest ? `The next card comes back ${soonest}.` : 'You have started all the new cards you planned for today.'}</p>
      <div className={styles.buttons}>
        {due + fresh > 0 && <Link to={paths.studyCards({ deck: deckId })} className={buttonClass({ variant: 'primary' })}>Start</Link>}
        <Link to={paths.studyCards({ deck: deckId, all: true })} className={buttonClass()}>Go over all {cards.length}</Link>
      </div>
    </section>
  );
}

/** `8 due and 4 new. 12 more new ones are kept for later days.` */
export function dueDetail(due: number, fresh: number, unseen: number): string {
  const now = [due && `${due} due`, fresh && `${fresh} new`].filter(Boolean).join(' and ');
  const later = unseen - fresh;
  return `${now}.${later ? ` ${later} more new ${later === 1 ? 'one is' : 'ones are'} kept for later days.` : ''}`;
}
