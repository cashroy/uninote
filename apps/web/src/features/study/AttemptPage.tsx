import type { Attempt, AttemptAnswer, QuizQuestion } from '@uninote/core';
import { deviceZone, zonedParts } from '@uninote/core';
import { answersOf, endsAt, handIn, isAnswered, isRight, markLate, optionsFor, saveAnswer, scoreOf } from '@uninote/core/study';
import { Button, cx, Dialog, EmptyState, IconBack, IconButton, IconCheck, IconChecklist, IconClose, IconNext, Kbd, TextArea, useToast } from '@uninote/ui';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { NotFound } from '../../app/ErrorPage';
import { useDb, useLive } from '../../data';
import { clockFace } from '../focus/timer';
import { SourceLink } from '../make/SourceLink';
import { MarkdownView } from '../notes/MarkdownView';
import { showTime } from '../plan/clock';
import { CompareWithAi } from './CompareWithAi';
import styles from './study.module.css';
import { useAttempts } from './useAttempts';
import { usePending } from './usePending';
import { plural } from './useStudy';
import { isBusy, StudyWindow, useBack } from './Window';

interface Asked {
  question: QuizQuestion;
  answer: AttemptAnswer;
}

/** One sitting of practice questions. Everything is kept as it is answered, so it can be left at any time. */
export default function AttemptPage() {
  const { attemptId = '' } = useParams();
  const found = useLive(async (db) => {
    const attempt = await db.attempts.get(attemptId);
    if (!attempt) return { attempt };
    const own = attempt.quizId ? await db.quizzes.get(attempt.quizId) : undefined;
    const quizzes = attempt.quizId ? (own ? [own] : []) : await db.quizzes.list({ where: { paperId: attempt.paperId } });
    const test = attempt.taskId ? await db.tasks.get(attempt.taskId) : undefined;
    const paper = await db.papers.get(attempt.paperId);
    return { attempt, paper, title: own?.title ?? test?.title ?? (paper ? `${paper.name} questions` : 'Questions'), questions: new Map(quizzes.flatMap((q) => q.questions).map((q) => [q.id, q])) };
  }, [attemptId]);
  const back = useBack(found?.paper);
  if (!found) return null;
  if (!found.attempt) return <NotFound />;
  const { attempt, title, questions } = found;
  const asked = answersOf(attempt).flatMap((answer) => {
    const question = questions.get(answer.questionId);
    return question ? [{ question, answer }] : [];
  });
  const props = { attempt, title, asked, questions, back };
  if (!asked.length) {
    return (
      <StudyWindow title={title} onBack={back}>
        <EmptyState icon={IconChecklist} title="These questions are gone" action={<Button onClick={back}>Go back</Button>}>They were deleted since you started.</EmptyState>
      </StudyWindow>
    );
  }
  if (attempt.finishedAt) return <Results key="results" {...props} />;
  return attempt.minutes ? <Timed key="timed" {...props} /> : <Practice key="practice" {...props} />;
}

interface Props {
  attempt: Attempt;
  title: string;
  asked: Asked[];
  questions: ReadonlyMap<string, QuizQuestion>;
  back: () => void;
}

/** Which question is open. It is in the address, so coming back from a source page finds the same one. */
function usePlace(asked: Asked[], start: number) {
  const [query, setQuery] = useSearchParams();
  const wanted = Number(query.get('q'));
  const [first] = useState(start);
  const at = Number.isInteger(wanted) && wanted >= 1 && wanted <= asked.length ? wanted - 1 : Math.min(first, asked.length - 1);
  const go = useCallback((to: number) => setQuery({ q: String(to + 1) }, { replace: true }), [setQuery]);
  // Before going to a source, the address has to say where we were.
  useEffect(() => {
    if (!query.has('q')) go(at);
  }, [query, go, at]);
  return { at, go };
}

/** Moves the focus to a new question, or to how the answer was marked, so that it is read out. */
function useReadOut(what: string) {
  const place = useRef<HTMLDivElement>(null);
  const last = useRef(what);
  useEffect(() => {
    if (last.current === what) return;
    last.current = what;
    place.current?.focus({ preventScroll: true });
    place.current?.scrollIntoView({ block: 'nearest' });
  }, [what]);
  return place;
}

const firstOpen = (asked: Asked[]) => Math.max(0, asked.findIndex((a) => a.answer.correct === null));

// ---- one at a time, marked as you go

function Practice({ attempt, title, asked, questions, back }: Props) {
  const db = useDb();
  const { at, go } = usePlace(asked, firstOpen(asked));
  const { question, answer } = asked[at]!;
  const save = useSaver(attempt.id);
  const left = asked.filter((a) => a.answer.correct === null).length;
  const marked = answer.correct !== null;
  const place = useReadOut(`${question.id}${marked}${!!answer.response}`);
  const options = useMemo(() => optionsFor(question, attempt.id), [question, attempt.id]);

  /** The next one without a mark, going round to those that were skipped. */
  const next = useCallback(() => {
    const order = [...asked.keys()].map((i) => (at + 1 + i) % asked.length);
    const to = order.find((i) => i !== at && asked[i]!.answer.correct === null);
    if (to !== undefined) go(to);
    else if (!left) void handIn(db, attempt.id, questions, Date.now());
  }, [asked, at, attempt.id, db, go, left, questions]);
  const choose = useCallback((response: string) => save(question.id, { response, correct: isRight(question, response) }), [question, save]);
  const mark = useCallback((correct: boolean) => save(question.id, { correct }), [question.id, save]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isBusy(e) || e.repeat || e.ctrlKey || e.metaKey) return;
      const option = options[Number(e.key) - 1];
      if (question.type === 'choice' && !marked && option) choose(option);
      else if (marked && (e.key === 'Enter' || e.key === ' ') && !(e.target as Element | null)?.closest?.('button, a')) next();
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [choose, marked, next, options, question.type]);

  const waiting = question.type === 'short' && !marked && !!answer.response;
  return (
    <StudyWindow
      title={title} onBack={back} detail={`Question ${at + 1} of ${asked.length}`} tools={<Steps at={at} count={asked.length} go={go} />}
      footer={
        marked ? <Button variant="primary" size="lg" wide onClick={next}>{left ? 'Next question' : 'See how it went'}</Button>
          : waiting ? <SelfMark onMark={mark} /> : question.type === 'choice' && asked.length > 1 && left > 1 && <Button wide variant="quiet" onClick={next}>Skip for now</Button>
      }
    >
      <div className={styles.stage}>
        <div className={styles.sheet}>
          <div ref={place} tabIndex={-1} className={styles.focusable}>
            {marked && <Verdict right={answer.correct!} blank={!answer.response} />}
            <MarkdownView key={question.id} body={question.prompt} label="Question" className={styles.question} />
          </div>
          {question.type === 'choice' ? <Options question={question} options={options} response={answer.response} marked={marked} onChoose={choose} />
            : answer.response || marked ? <Compared asked={{ question, answer }} withAi={!marked} />
            : <ShortAnswer key={question.id} attemptId={attempt.id} questionId={question.id} onDone={(response) => save(question.id, response ? { response } : { correct: false })} />}
          {marked && <Why question={question} />}
        </div>
      </div>
    </StudyWindow>
  );
}

function useSaver(attemptId: string) {
  const db = useDb();
  const toast = useToast();
  return useCallback((questionId: string, change: Partial<Pick<AttemptAnswer, 'response' | 'correct'>>) =>
    void saveAnswer(db, attemptId, questionId, change).catch((error: unknown) => {
      console.error(error);
      toast({ text: 'That was not saved. The device may be full. Free some space and try again.' });
    }), [attemptId, db, toast]);
}

function Steps({ at, count, go }: { at: number; count: number; go: (to: number) => void }) {
  return (
    <>
      <IconButton icon={IconBack} label="Question before" disabled={at === 0} onClick={() => go(at - 1)} />
      <IconButton icon={IconNext} label="Question after" disabled={at === count - 1} onClick={() => go(at + 1)} />
    </>
  );
}

function Verdict({ right, blank }: { right: boolean; blank?: boolean }) {
  return <p className={styles.verdict}>{right ? <IconCheck aria-hidden /> : <IconClose aria-hidden />}{right ? 'Right' : blank ? 'Not known yet' : 'Not right'}</p>;
}

function Options({ question, options, response, marked, onChoose }: { question: QuizQuestion; options: string[]; response: string; marked: boolean; onChoose: (option: string) => void }) {
  return (
    <ul className={styles.options}>
      {options.map((o, i) => {
        const [right, yours] = [marked && o === question.answer, o === response];
        const words = marked && (right ? (yours ? 'Your answer, right' : 'The right answer') : yours && 'Your answer');
        const inside = (
          <>
            <span className={styles.optionLead}>{right ? <IconCheck aria-hidden /> : marked && yours ? <IconClose aria-hidden /> : !marked && <Kbd keys={String(i + 1)} />}</span>
            <MarkdownView body={o} />
            {words && <span className={styles.optionWord}>{words}</span>}
          </>
        );
        return (
          <li key={o}>
            {marked ? <div className={cx(styles.option, right && styles.optionRight, yours && styles.optionYours)}>{inside}</div>
              : <button type="button" className={styles.option} onClick={() => onChoose(o)}>{inside}</button>}
          </li>
        );
      })}
    </ul>
  );
}

/** What is being typed stays on this device until it is compared, so that leaving halfway loses nothing. */
function ShortAnswer({ attemptId, questionId, onDone }: { attemptId: string; questionId: string; onDone: (response: string) => void }) {
  const db = useDb();
  const key = `${attemptId}|${questionId}`;
  const [text, setText] = useState('');
  const [tried, setTried] = useState(false);
  const typed = useRef(false);
  useEffect(() => {
    let stopped = false;
    void db.local.get<string>('study-drafts', key).then((saved) => saved && !stopped && !typed.current && setText(saved));
    return () => void (stopped = true);
  }, [db, key]);
  const done = (response: string) => {
    void db.local.remove('study-drafts', key);
    onDone(response);
  };
  const compare = () => (text.trim() ? done(text.trim()) : setTried(true));
  return (
    <form
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault();
        compare();
      }}
    >
      <TextArea
        label="Your answer" rows={4} value={text} maxLength={5000} error={tried && !text.trim() ? 'Write something first, even a guess. Or press I do not know.' : null}
        onChange={(e) => {
          typed.current = true;
          setText(e.target.value);
          void db.local.set('study-drafts', key, e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
          e.preventDefault();
          compare();
        }}
      />
      <div className={styles.buttons}>
        <Button type="submit" variant="primary">Compare with the answer</Button>
        <Button variant="quiet" onClick={() => done('')}>I do not know</Button>
      </div>
    </form>
  );
}

function Compared({ asked: { question, answer }, withAi }: { asked: Asked; withAi?: boolean }) {
  const [asking, setAsking] = useState(false);
  return (
    <div className={styles.compared}>
      {answer.response && <section><h2>You wrote</h2><p className={styles.typed}>{answer.response}</p></section>}
      <section><h2>The answer</h2><MarkdownView body={question.answer} /></section>
      {withAi && <div><Button size="sm" onClick={() => setAsking(true)}>Ask AI to compare them</Button></div>}
      {asking && <CompareWithAi question={question} response={answer.response} onClose={() => setAsking(false)} />}
    </div>
  );
}

function SelfMark({ onMark }: { onMark: (right: boolean) => void }) {
  return (
    <div className={styles.mark} role="group" aria-labelledby="self-mark">
      <p id="self-mark">Did you have it?</p>
      <Button size="lg" icon={IconClose} onClick={() => onMark(false)}>Not quite</Button>
      <Button size="lg" icon={IconCheck} onClick={() => onMark(true)}>I had it</Button>
    </div>
  );
}

function Why({ question }: { question: QuizQuestion }) {
  return (
    <div className={styles.why}>
      {question.explanation && <><h2>Why</h2><MarkdownView body={question.explanation} /></>}
      <SourceLink source={question.source} />
    </div>
  );
}

// ---- under time, marked at the end

function useNow(every: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, every);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [every]);
  return now;
}

function Timed({ attempt, title, asked, questions, back }: Props) {
  const db = useDb();
  const { at, go } = usePlace(asked, Math.max(0, asked.findIndex((a) => !isAnswered(a.answer))));
  const { question, answer } = asked[at]!;
  const save = useSaver(attempt.id);
  const now = useNow(500);
  const [asking, setAsking] = useState(false);
  const place = useReadOut(question.id);
  const options = useMemo(() => optionsFor(question, attempt.id), [question, attempt.id]);
  const ends = endsAt(attempt)!;
  const over = now >= ends;
  const blank = asked.filter((a) => !isAnswered(a.answer)).length;
  // Typing is saved now and then, and always before anything else happens.
  const typing = useRef<{ id: string; text: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const flush = useCallback(async () => {
    const last = typing.current;
    if (!last) return;
    typing.current = null;
    clearTimeout(last.timer);
    await saveAnswer(db, attempt.id, last.id, { response: last.text.trim() });
  }, [db, attempt.id]);
  useEffect(() => {
    const leave = () => void flush();
    document.addEventListener('visibilitychange', leave);
    return () => {
      document.removeEventListener('visibilitychange', leave);
      leave();
    };
  }, [flush]);
  const finish = useCallback(async () => {
    await flush();
    await handIn(db, attempt.id, questions, Date.now());
  }, [attempt.id, db, flush, questions]);
  useEffect(() => {
    if (over) void finish();
  }, [over, finish]);
  const move = (to: number) => {
    void flush();
    go(to);
  };
  const minutes = Math.ceil((ends - now) / 60_000);
  if (over) return null;
  return (
    <StudyWindow
      title={title} detail={`Question ${at + 1} of ${asked.length}`} onBack={back}
      tools={
        <>
          <span role="timer" className={styles.clock} aria-label={`${plural(minutes, 'minute')} left`}>{clockFace(ends - now)}</span>
          <span role="status" className="u-hidden">{[10, 5, 1].includes(minutes) && minutes < attempt.minutes! ? `${plural(minutes, 'minute')} left` : ''}</span>
          <Button size="sm" onClick={() => setAsking(true)}>Hand in</Button>
        </>
      }
      footer={
        <div className={styles.pair}>
          <Button size="lg" disabled={at === 0} onClick={() => move(at - 1)}>Before</Button>
          {at === asked.length - 1 ? <Button size="lg" variant="primary" onClick={() => setAsking(true)}>Hand in</Button> : <Button size="lg" variant="primary" onClick={() => move(at + 1)}>Next question</Button>}
        </div>
      }
    >
      <div className={styles.stage}>
        <div className={styles.sheet}>
          <nav aria-label="Questions" className={styles.dots}>
            {asked.map((a, i) => (
              <button
                key={a.question.id} type="button" aria-current={i === at ? 'step' : undefined} className={cx(isAnswered(a.answer) && styles.dotDone)}
                aria-label={`Question ${i + 1}, ${isAnswered(a.answer) ? 'answered' : 'not answered'}`} onClick={() => move(i)}
              >
                {i + 1}
              </button>
            ))}
          </nav>
          <div ref={place} tabIndex={-1} className={styles.focusable}><MarkdownView key={question.id} body={question.prompt} label="Question" className={styles.question} /></div>
          {question.type === 'choice' ? (
            <Radios key={question.id} name={question.id} options={options} value={answer.response} onChange={(response) => save(question.id, { response })} />
          ) : (
            <TextArea
              key={question.id} label="Your answer" rows={6} defaultValue={answer.response} maxLength={5000} hint="You compare it with the answer yourself afterwards."
              onChange={(e) => {
                if (typing.current) clearTimeout(typing.current.timer);
                typing.current = { id: question.id, text: e.target.value, timer: setTimeout(() => void flush(), 1500) };
              }}
              onBlur={() => void flush()}
            />
          )}
        </div>
      </div>
      <Dialog
        open={asking} onClose={() => setAsking(false)} title="Hand in now?"
        footer={<><Button onClick={() => setAsking(false)}>Keep going</Button><Button variant="primary" onClick={() => void finish()}>Hand in</Button></>}
      >
        <p>{blank ? `${plural(blank, 'question is', 'questions are')} not answered. ` : ''}You still have {plural(minutes, 'minute')}. After this you see how it went.</p>
      </Dialog>
    </StudyWindow>
  );
}

function Radios({ name, options, value, onChange }: { name: string; options: string[]; value: string; onChange: (value: string) => void }) {
  const [shown, choose] = usePending(value, onChange);
  return (
    <fieldset className={styles.radios}>
      <legend className="u-hidden">Options</legend>
      {options.map((o) => (
        <label key={o} className={styles.option}>
          <input type="radio" name={name} checked={shown === o} onChange={() => choose(o)} />
          <MarkdownView body={o} />
        </label>
      ))}
    </fieldset>
  );
}

// ---- how it went

function Results({ attempt, title, asked, questions, back }: Props) {
  const db = useDb();
  useEffect(() => void markLate(db, attempt, questions).catch((e: unknown) => console.warn('Answers from another device could not be marked.', e)), [db, attempt, questions]);
  const { start } = useAttempts();
  const save = useSaver(attempt.id);
  const score = scoreOf({ answers: asked.map((a) => a.answer) });
  const missed = asked.filter((a) => a.answer.correct === false || (a.answer.correct === null && !a.answer.response));
  const again = (questionIds: string[]) => void start({ quizId: attempt.quizId, paperId: attempt.paperId, taskId: attempt.taskId, questionIds }, true);
  const spent = Math.max(1, Math.round((attempt.finishedAt! - attempt.startedAt) / 60_000));
  const notes: ReactNode[] = [
    score.unmarked > 0 && `${plural(score.unmarked, 'short answer')} to mark yourself, below.`,
    score.blank > 0 && `${score.blank} not answered.`,
    attempt.minutes && `You took ${plural(spent, 'minute')} of ${attempt.minutes}, and handed in at ${showTime(zonedParts(attempt.finishedAt!, deviceZone()).time)}.`,
  ].filter(Boolean);
  return (
    <StudyWindow title={title} detail="How it went" onBack={back}>
      <div className={styles.stage}>
        <div className={styles.sheet}>
          <section className={styles.panel} aria-label="Result">
            <p className={styles.big} role="status">{score.right} of {score.asked} right{score.unmarked ? ' so far' : ''}</p>
            {notes.length > 0 && <p className={styles.quiet}>{notes.join(' ')}</p>}
            <div className={styles.buttons}>
              {missed.length > 0 && missed.length < asked.length && <Button variant="primary" onClick={() => again(missed.map((a) => a.question.id))}>Practise the {missed.length === 1 ? 'one' : missed.length} you missed</Button>}
              <Button variant={missed.length > 0 && missed.length < asked.length ? 'secondary' : 'primary'} onClick={back}>Done</Button>
              <Button variant="quiet" onClick={() => again(asked.map((a) => a.question.id))}>Try them all again</Button>
            </div>
          </section>
          <ol className={styles.results}>
            {asked.map(({ question, answer }, i) => (
              <li key={question.id} aria-label={`Question ${i + 1}`}>
                {answer.correct !== null ? <Verdict right={answer.correct} blank={!answer.response} /> : <p className={styles.verdict}>{answer.response ? 'Mark this one yourself' : 'Not answered'}</p>}
                <MarkdownView body={question.prompt} className={styles.asked} />
                {question.type === 'choice'
                  ? <Options question={question} options={optionsFor(question, attempt.id)} response={answer.response} marked onChoose={() => undefined} />
                  : <Compared asked={{ question, answer }} withAi={answer.correct === null && !!answer.response} />}
                {answer.correct === null && answer.response && <SelfMarkRow onMark={(correct) => save(question.id, { correct })} n={i + 1} />}
                <Why question={question} />
              </li>
            ))}
          </ol>
        </div>
      </div>
    </StudyWindow>
  );
}

function SelfMarkRow({ onMark, n }: { onMark: (right: boolean) => void; n: number }) {
  return (
    <div className={styles.buttons} role="group" aria-label={`Mark question ${n}`}>
      <Button icon={IconCheck} onClick={() => onMark(true)}>I had it</Button>
      <Button icon={IconClose} onClick={() => onMark(false)}>Not quite</Button>
    </div>
  );
}
