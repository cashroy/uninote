import { type Card, deviceZone, localDate } from '@uninote/core';
import { type Answer, answerCard, answered, leftIn, nextCard, type Queue, type Rating, undoAnswer, without } from '@uninote/core/study';
import { Button, EmptyState, IconButton, IconCheck, IconEdit, IconLayers, IconUndo, Kbd, useToast } from '@uninote/ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { NotFound } from '../../app/ErrorPage';
import { useDates, useDb, useLibrary } from '../../data';
import { SourceLink } from '../make/SourceLink';
import { MarkdownView } from '../notes/MarkdownView';
import { lower } from '../plan/usePlan';
import { CardDialog } from './CardDialog';
import { openSession, type Scope, type Session, waitWords } from './session';
import styles from './study.module.css';
import { plural } from './useStudy';
import { isBusy, StudyWindow, useBack } from './Window';

const RATINGS: { rating: Rating; label: string }[] = [{ rating: 1, label: 'Forgot' }, { rating: 2, label: 'Hard' }, { rating: 3, label: 'Good' }, { rating: 4, label: 'Easy' }];
const MORE = 10;

/** Going over cards. Every answer is saved as it is given, so there is nothing to lose by leaving. */
export default function ReviewPage() {
  const db = useDb();
  const { settings } = useLibrary();
  const [query] = useSearchParams();
  const asked = query.toString();
  const [round, setRound] = useState({ asked, extra: 0, at: 0 });
  const [found, setFound] = useState<{ round: typeof round; session: Session | undefined }>();
  if (round.asked !== asked) setRound({ asked, extra: 0, at: 0 });
  const perDay = useRef(settings.newCardsPerDay);
  perDay.current = settings.newCardsPerDay;
  useEffect(() => {
    let stopped = false;
    const q = new URLSearchParams(round.asked);
    const scope: Scope = { deck: q.get('deck'), paper: q.get('paper'), test: q.get('test'), topic: q.get('topic'), all: q.has('all') };
    void openSession(db, scope, perDay.current, round.extra).then((session) => !stopped && setFound({ round, session }));
    return () => void (stopped = true);
  }, [db, round]);
  if (found?.round !== round) return null;
  if (!found.session) return <NotFound />;
  return <Review key={`${asked}|${round.at}`} session={found.session} onMore={() => setRound({ asked, extra: round.extra + MORE, at: round.at + 1 })} />;
}

interface Step {
  answer: Answer;
  /** The queue and the card as they were before it. */
  queue: Queue;
  card: Card;
}

function Review({ session, onMore }: { session: Session; onMore: () => void }) {
  const db = useDb();
  const toast = useToast();
  const back = useBack(session.paper);
  const [state, setState] = useState(() => ({ queue: session.queue, card: nextCard(session.queue, Date.now()), revealed: false }));
  const [steps, setSteps] = useState<Step[]>([]);
  const [editing, setEditing] = useState(false);
  const busy = useRef(false);
  const place = useRef<HTMLDivElement>(null);
  const { queue, card, revealed } = state;

  // Read out what has just appeared, and let the next key press land here.
  const focused = useRef(`${card?.id}false`);
  const showing = `${card?.id}${revealed}${steps.length}`;
  useEffect(() => {
    if (focused.current === showing) return;
    focused.current = showing;
    place.current?.focus({ preventScroll: true });
    if (!revealed) place.current?.closest(`.${styles.scroll}`)?.scrollTo(0, 0);
  }, [showing, revealed]);

  const reveal = useCallback(() => setState((s) => ({ ...s, revealed: true })), []);
  const once = useCallback(async (work: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await work();
    } catch (error) {
      console.error(error);
      toast({ text: 'That was not saved. The device may be full. Free some space and try again.' });
    } finally {
      busy.current = false;
    }
  }, [toast]);
  const move = useCallback((to: Queue) => setState({ queue: to, card: nextCard(to, Date.now()), revealed: false }), []);
  const rate = useCallback((rating: Rating) => once(async () => {
    if (!card) return;
    const answer = await answerCard(db, card.id, rating, Date.now(), deviceZone());
    // Deleted somewhere else in the meantime.
    if (!answer) return move(without(queue, card.id));
    setSteps((all) => [...all, { answer, queue, card }]);
    move(answered(queue, { ...card, ...answer.after }));
  }), [card, db, move, once, queue]);
  const undo = useCallback(() => once(async () => {
    const last = steps.at(-1);
    if (!last) return;
    await undoAnswer(db, last.answer, deviceZone());
    setSteps(steps.slice(0, -1));
    setState({ queue: last.queue, card: (await db.cards.get(last.card.id)) ?? last.card, revealed: true });
  }), [db, once, steps]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isBusy(e) || e.repeat) return;
      const key = e.key.toLowerCase();
      const press = key === ' ' || key === 'enter';
      if (key === 'z') void undo();
      else if (e.ctrlKey || e.metaKey) return;
      // A button that has the focus does its own thing.
      else if (press && (e.target as Element | null)?.closest?.('button, a')) return;
      else if (card && !revealed && press) reveal();
      else if (card && revealed && press) void rate(3);
      else if (card && revealed && /^[1-4]$/.test(key)) void rate(Number(key) as Rating);
      else if (card && key === 'e') setEditing(true);
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [card, rate, reveal, revealed, undo]);

  const now = useMemo(() => (revealed ? Date.now() : 0), [revealed]);
  const left = leftIn(queue);
  return (
    <StudyWindow
      title={session.title} onBack={back} detail={card ? `${left} left` : undefined}
      tools={
        <>
          {card && <IconButton icon={IconEdit} label="Edit this card" keys="e" onClick={() => setEditing(true)} />}
          <IconButton icon={IconUndo} label="Undo the last answer" keys="z" disabled={!steps.length} onClick={() => void undo()} />
        </>
      }
      footer={card && (revealed ? (
        <div className={styles.ratings} role="group" aria-label="How well did you know it?">
          {RATINGS.map(({ rating, label }) => (
            <button key={rating} type="button" className={styles.rating} onClick={() => void rate(rating)}>
              <span><strong>{label}</strong><span aria-hidden><Kbd keys={String(rating)} /></span></span>
              <small><span className="u-hidden">, back in </span>{waitWords(card, rating, now)}</small>
            </button>
          ))}
        </div>
      ) : <Button variant="primary" size="lg" wide onClick={reveal}>Show answer <span className={styles.onRed}><Kbd keys="space" /></span></Button>)}
    >
      <div ref={place} tabIndex={-1} className={styles.stage}>
        {card ? (
          // The button below does the same, so this is only a bigger place to tap.
          // eslint-disable-next-line jsx-a11y/click-events-have-key-events
          <div className={styles.card} onClick={revealed ? undefined : reveal}>
            <MarkdownView key={`${card.id}${card.front}`} body={card.front} label="Question" className={styles.question} />
            {revealed && (
              <div className={styles.answer}>
                <MarkdownView key={card.back} body={card.back} label="Answer" />
                <SourceLink source={card.source} />
              </div>
            )}
          </div>
        ) : <Finished session={session} steps={steps} onBack={back} onMore={onMore} />}
      </div>
      {editing && card && (
        <CardDialog
          card={card} deckId={card.deckId} position={card.position} onClose={() => setEditing(false)}
          onSaved={({ front, back }) => setState((s) => {
            const swap = (c: Card) => (c.id === card.id ? { ...c, front, back } : c);
            return { ...s, card: s.card && swap(s.card), queue: { cards: s.queue.cards.map(swap), soon: s.queue.soon.map(swap) } };
          })}
        />
      )}
    </StudyWindow>
  );
}

function Finished({ session, steps, onBack, onMore }: { session: Session; steps: Step[]; onBack: () => void; onMore: () => void }) {
  const { relative } = useDates();
  const forgot = new Set(steps.filter((s) => s.answer.after.lastRating === 1).map((s) => s.card.id)).size;
  const seen = new Set(steps.map((s) => s.card.id)).size;
  const dates = [session.nextAt, ...steps.map((s) => s.answer.after.dueAt)].filter((d): d is number => d !== null && localDate(new Date(d)) > localDate());
  const next = dates.length ? `The next one comes back ${lower(relative(localDate(new Date(Math.min(...dates)))))}.` : '';
  const held = session.heldBack;
  return (
    <EmptyState
      icon={steps.length ? IconCheck : IconLayers} title={steps.length ? 'That is all of them' : session.total ? 'Nothing is due' : 'No cards here'}
      action={
        <>
          <Button variant="primary" onClick={onBack}>Done</Button>
          {held > 0 && <Button onClick={onMore}>Start {Math.min(held, MORE)} more new {held === 1 ? 'card' : 'cards'}</Button>}
        </>
      }
    >
      {[
        steps.length > 0 && `You went over ${plural(seen, 'card')}${forgot ? `, and forgot ${forgot === seen ? (seen === 1 ? 'it' : 'them all') : forgot} at first` : ''}.`,
        next, held > 0 && `${plural(held, 'new card is', 'new cards are')} kept for later days.`,
        !session.total && 'There is nothing to go over yet.',
      ].filter(Boolean).join(' ')}
    </EmptyState>
  );
}
