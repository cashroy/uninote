import { daysBetween, localDate, type Paper, type Task } from '@uninote/core';
import { byNeed, type Level, type Topic } from '@uninote/core/study';
import { Button, buttonClass, EmptyState, IconAdd, IconChecklist, IconLayers, IconStudy, ListRow, PaperDot } from '@uninote/ui';
import { type ReactNode, useId, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { paths } from '../../app/paths';
import { useDates, useLibrary, useWords } from '../../data';
import MakeFromPaper from '../make/MakeFromPaper';
import { usePlanClock } from '../plan/clock';
import { TaskDialog } from '../plan/TaskDialog';
import { lower } from '../plan/usePlan';
import { dueDetail } from './DeckView';
import { NewSet } from './NewSet';
import styles from './study.module.css';
import { useAttempts } from './useAttempts';
import { dueIn, lastFinished, nextUp, openAttempts, plural, scoreWords, type Study, useStudy, useTopics } from './useStudy';

type Adding = 'cards' | 'questions' | 'make' | 'test' | null;

/** What there is to study in one paper, or in all of them, with one thing to do next on top. */
export function StudyHome({ paper }: { paper?: Paper }) {
  const study = useStudy(paper);
  const { today } = useLibrary();
  const topics = useTopics(study, today);
  const navigate = useNavigate();
  const [adding, setAdding] = useState<Adding>(null);
  if (!study || !topics) return null;
  const close = () => setAdding(null);
  const paperId = paper?.id ?? null;
  const add = (
    <div className={styles.buttons}>
      <Button icon={IconLayers} onClick={() => setAdding('cards')}>Write cards</Button>
      <Button icon={IconChecklist} onClick={() => setAdding('questions')}>Write questions</Button>
      <Button onClick={() => setAdding('make')}>Make with AI</Button>
    </div>
  );
  const empty = nextUp(study).kind === 'empty';
  return (
    <div className={styles.sections}>
      {empty ? (
        <EmptyState icon={IconStudy} title="Nothing to study yet" action={<div className={styles.middleButtons}><Button variant="primary" onClick={() => setAdding('cards')}>Write cards</Button><Button onClick={() => setAdding('questions')}>Write questions</Button><Button onClick={() => setAdding('make')}>Make with AI</Button></div>}>
          Write your own cards and questions, or have them made from your slides and notes. The ones that are due show up here each day.
        </EmptyState>
      ) : <NextUp study={study} paper={paper} />}
      <Tests study={study} paper={paper} onAdd={() => setAdding('test')} />
      {!empty && (paper ? <Sets study={study} /> : <Papers study={study} />)}
      {!empty && <Topics topics={topics} paper={paper} />}
      {!empty && <Section title="Add more">{add}</Section>}
      {(adding === 'cards' || adding === 'questions') && <NewSet kind={adding} paperId={paperId} onClose={close} />}
      {adding === 'make' && <MakeFromPaper paperId={paperId} onClose={close} />}
      {adding === 'test' && <TaskDialog start={{ kind: 'test', paperId }} onClose={close} onSaved={(t) => void navigate(paths.testPrep(t.id))} />}
    </div>
  );
}

export function Section({ title, end, children }: { title: string; end?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <div className={styles.sectionHead}><h2 id={id}>{title}</h2>{end}</div>
      {children}
    </section>
  );
}

function NextUp({ study, paper }: { study: Study; paper: Paper | undefined }) {
  const { relative } = useDates();
  const { start, resume } = useAttempts();
  const { papers } = useLibrary();
  const next = nextUp(study);
  const panel = (title: string, detail: string, action?: ReactNode) => (
    <section className={styles.panel} aria-label="Do this next">
      <p className={styles.big}>{title}</p>
      <p className={styles.quiet}>{detail}</p>
      {action && <div className={styles.buttons}>{action}</div>}
    </section>
  );
  const nameOf = (id: string) => (paper ? '' : papers.find((p) => p.id === id)?.name ?? '');
  switch (next.kind) {
    case 'cards':
      return panel(`${plural(next.due + next.fresh, 'card')} to go over`, dueDetail(next.due, next.fresh, study.cards.filter((c) => c.state === 'new').length), <Link to={paths.studyCards(paper ? { paper: paper.id } : {})} className={buttonClass({ variant: 'primary' })}>Start</Link>);
    case 'attempt': {
      const { attempt } = next;
      const title = study.quizzes.find((q) => q.id === attempt.quizId)?.title ?? study.tests.find((t) => t.id === attempt.taskId)?.title ?? 'Practice questions';
      const done = attempt.answers.filter((a) => a.correct !== null || a.response).length;
      return panel(title, `${attempt.minutes ? 'The clock is running. ' : ''}You answered ${done} of ${attempt.answers.length}.`, <Button variant="primary" onClick={() => resume(attempt)}>Carry on</Button>);
    }
    case 'missed':
      return panel(`${plural(next.questionIds.length, 'question')} to try again`, ['No cards are due. These were not right the last time.', nameOf(next.paperId)].filter(Boolean).join(' '), <Button variant="primary" onClick={() => void start({ paperId: next.paperId, questionIds: next.questionIds })}>Practise them</Button>);
    case 'quiz':
      return panel(next.quiz.title, [`${plural(next.quiz.questions.length, 'question')} you have not tried.`, nameOf(next.quiz.paperId)].filter(Boolean).join(' '), <Button variant="primary" onClick={() => void start({ paperId: next.quiz.paperId, quizId: next.quiz.id, questionIds: next.quiz.questions.map((q) => q.id) })}>Start</Button>);
    case 'done':
      return panel('Nothing is due', next.next !== null ? `The next card comes back ${lower(relative(localDate(new Date(next.next))))}.` : 'You have gone through everything here.');
    default: return null;
  }
}

/** `Friday, in 3 days` */
export function whenWords(date: string, clock: ReturnType<typeof usePlanClock>): string {
  const days = daysBetween(clock.today, date);
  return days > 1 ? `${clock.relative(date)}, in ${days} days` : clock.relative(date);
}
export const comingTests = (tests: readonly Task[], today: string): Task[] =>
  tests.filter((t) => !t.dueDate || t.dueDate >= today).sort((a, b) => ((a.dueDate ?? '9') < (b.dueDate ?? '9') ? -1 : 1));

function Tests({ study, paper, onAdd }: { study: Study; paper: Paper | undefined; onAdd: () => void }) {
  const clock = usePlanClock(60_000);
  const { papers } = useLibrary();
  const tests = comingTests(study.tests, clock.today);
  const known = new Set(study.items.map((i) => i.id));
  return (
    <Section title="Tests and exams" end={<Button size="sm" variant="quiet" icon={IconAdd} onClick={onAdd}>Add a test</Button>}>
      {tests.length ? (
        <ul className={styles.rows}>
          {tests.map((t) => {
            const covers = t.coverage.filter((id) => known.has(id));
            const own = !paper && papers.find((p) => p.id === t.paperId);
            return (
              <li key={t.id}>
                <ListRow
                  title={t.title} {...(own ? { lead: <PaperDot colour={own.colour} /> } : {})}
                  detail={[own && own.name, t.dueDate ? whenWords(t.dueDate, clock) : 'No date yet'].filter(Boolean).join(' · ')}
                  trail={covers.length ? `${covers.filter((id) => t.prep[id]).length} of ${covers.length} gone over` : 'Make a plan'}
                  link={(p) => <Link to={paths.testPrep(t.id)} {...p} />}
                />
              </li>
            );
          })}
        </ul>
      ) : <p className={styles.quiet}>None coming up. Add one to get a plan for the days before it.</p>}
    </Section>
  );
}

function Papers({ study }: { study: Study }) {
  const { papers } = useLibrary();
  const { Many } = useWords();
  const deckPaper = new Map(study.decks.map((d) => [d.id, d.paperId]));
  return (
    <Section title={Many}>
      <ul className={styles.rows}>
        {papers.map((p) => {
          const cards = study.cards.filter((c) => deckPaper.get(c.deckId) === p.id);
          const questions = study.quizzes.reduce((n, q) => n + (q.paperId === p.id ? q.questions.length : 0), 0);
          const { due, fresh } = dueIn(cards, study.freshLeft);
          return (
            <li key={p.id}>
              <ListRow
                title={p.name} lead={<PaperDot colour={p.colour} />} trail={due + fresh ? `${due + fresh} to go over` : ''}
                detail={[cards.length && plural(cards.length, 'card'), questions && plural(questions, 'question')].filter(Boolean).join(', ') || 'Nothing yet'}
                link={(props) => <Link to={paths.paper(p.id, 'study')} {...props} />}
              />
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function Sets({ study }: { study: Study }) {
  const itemOf = (key: 'deckId' | 'quizId', id: string) => study.items.find((i) => i[key] === id);
  const decks = study.decks.flatMap((deck) => {
    const item = itemOf('deckId', deck.id);
    return item ? [{ item, cards: study.cards.filter((c) => c.deckId === deck.id) }] : [];
  });
  const quizzes = study.quizzes.flatMap((quiz) => {
    const item = itemOf('quizId', quiz.id);
    return item ? [{ item, quiz }] : [];
  });
  return (
    <>
      {decks.length > 0 && (
        <Section title="Cards">
          <ul className={styles.rows}>
            {decks.map(({ item, cards }) => {
              const { due, fresh } = dueIn(cards, study.freshLeft);
              return <li key={item.id}><ListRow icon={IconLayers} title={item.title} detail={plural(cards.length, 'card')} trail={due + fresh ? `${due + fresh} to go over` : ''} link={(p) => <Link to={paths.item(item)} {...p} />} /></li>;
            })}
          </ul>
        </Section>
      )}
      {quizzes.length > 0 && (
        <Section title="Questions">
          <ul className={styles.rows}>
            {quizzes.map(({ item, quiz }) => {
              const last = lastFinished(study.attempts, quiz.id);
              const open = openAttempts(study.attempts).some((a) => a.quizId === quiz.id);
              return <li key={item.id}><ListRow icon={IconChecklist} title={item.title} detail={plural(quiz.questions.length, 'question')} trail={open ? 'Not finished' : last ? scoreWords(last) : 'Not tried'} link={(p) => <Link to={paths.item(item)} {...p} />} /></li>;
            })}
          </ul>
        </Section>
      )}
    </>
  );
}

export const LEVELS: Record<Level, string> = { untried: 'Not tried', unsure: 'Too early to say', weak: 'Needs work', mixed: 'Getting there', strong: 'You know this' };
export function LevelWord({ level }: { level: Level }) {
  return <span className={level === 'weak' || level === 'strong' ? styles.strongWord : styles.level}>{LEVELS[level]}</span>;
}
/** Only counts, and only of what was really answered. */
export function topicDetail({ cards, questions, total, tried, known }: Pick<Topic, 'cards' | 'questions' | 'total' | 'tried' | 'known'>): string {
  if (!total) return 'No cards or questions yet';
  if (!tried) return [cards && plural(cards, 'card'), questions && plural(questions, 'question')].filter(Boolean).join(', ');
  return `Knew ${known} of the ${tried} you tried${total > tried ? `, ${total - tried} not tried` : ''}`;
}

const FEW = 6;
function Topics({ topics, paper }: { topics: Topic[]; paper: Paper | undefined }) {
  const [all, setAll] = useState(false);
  const { many } = useWords();
  // Over every paper, only what needs work. The rest is on each paper's own page.
  const list = topics.filter((t) => paper || t.level === 'weak').sort(byNeed);
  const tried = topics.some((t) => t.tried);
  if (!paper && !tried) return null;
  return (
    <Section title={paper ? 'What you know' : 'Worth another look'}>
      {!tried ? <p className={styles.quiet}>This fills in from your own answers, once you have gone over some cards or questions.</p>
        : !list.length ? <p className={styles.quiet}>Nothing stands out. Open one of your {many} to see each topic.</p> : (
          <>
            <ul className={styles.rows}>
              {list.slice(0, all ? undefined : FEW).map((t) => {
                const to = t.cards ? paths.studyCards({ ...(paper ? { paper: paper.id } : {}), topic: t.id, all: true }) : t.itemId ? paths.item({ id: t.itemId }) : null;
                return <li key={t.id}><ListRow title={t.title} detail={topicDetail(t)} trail={<LevelWord level={t.level} />} {...(to ? { link: (p) => <Link to={to} {...p} /> } : {})} /></li>;
              })}
            </ul>
            {list.length > FEW && <Button variant="quiet" size="sm" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${list.length}`}</Button>}
          </>
        )}
    </Section>
  );
}
