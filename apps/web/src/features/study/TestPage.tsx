import type { Item, Task } from '@uninote/core';
import { daysBetween, deviceZone } from '@uninote/core';
import { type Covered, covered, missedQuestions, type PrepDay, planPrep, shuffled } from '@uninote/core/study';
import { Button, buttonClass, cx, Dialog, EmptyState, IconButton, IconEdit, IconMore, IconStudy, ListRow, Menu, type MenuItem, Select } from '@uninote/ui';
import { type ReactNode, useState } from 'react';
import { Link, useParams } from 'react-router';
import { NotFound } from '../../app/ErrorPage';
import { Page } from '../../app/Page';
import { paths } from '../../app/paths';
import { useDb, useLibrary, useLive, useWords } from '../../data';
import { MakeDialog } from '../make/MakeDialog';
import { itemIcon, placeLabel, weekLabel } from '../papers/kinds';
import { usePlanClock } from '../plan/clock';
import { TaskDialog } from '../plan/TaskDialog';
import { useTaskActions } from '../plan/usePlan';
import { NewSet } from './NewSet';
import { coverable, pastPapers, prepTopics, setDone } from './prep';
import { isDocument } from './sets';
import { LevelWord, Section, topicDetail } from './StudyHome';
import styles from './study.module.css';
import { useAttempts } from './useAttempts';
import { plural, readStudy, type Study } from './useStudy';

type Open = { kind: 'edit' | 'covers' | 'timed' } | { kind: 'cards' | 'questions' | 'make'; item: Item } | { kind: 'style'; past: Item } | null;

/** Getting ready for one test: what it covers, what to do each day, and practice. */
export default function TestPage() {
  const { taskId = '' } = useParams();
  const { settings, today } = useLibrary();
  const found = useLive(async (db) => {
    const test = await db.tasks.get(taskId);
    if (!test || (test.kind !== 'test' && test.kind !== 'exam')) return {};
    const others = (await db.tasks.list()).filter((t) => t.id !== test.id && t.paperId === test.paperId && t.coverage.length > 0);
    const weight = (await db.assessments.list()).find((a) => a.taskId === test.id)?.weight ?? null;
    return {
      test, others, weight, paper: test.paperId ? await db.papers.get(test.paperId) : undefined,
      study: await readStudy(db, test.paperId ? [test.paperId] : [], settings.newCardsPerDay, Date.now(), deviceZone()),
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `today` is there to count again on a new day.
  }, [taskId, settings.newCardsPerDay, today]);
  if (!found) return null;
  if (!found.test) return <NotFound />;
  return <Prep key={taskId} test={found.test} study={found.study} others={found.others} weight={found.weight} paperName={found.paper?.name} />;
}

function Prep({ test, study, others, weight, paperName }: { test: Task; study: Study; others: Task[]; weight: number | null; paperName: string | undefined }) {
  const db = useDb();
  const { one } = useWords();
  const clock = usePlanClock(60_000);
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);
  const topics = covered(study, test.coverage, clock.now, deviceZone());
  const days = test.dueDate ? planPrep(prepTopics(test, topics), clock.today, test.dueDate) : [];
  const past = pastPapers(study.items);
  const questions = [...new Set(topics.flatMap((t) => t.questionIds))];
  const itemOf = (id: string) => study.items.find((i) => i.id === id)!;
  const toggle = (id: string, on: boolean) => void setDone(db, test.id, id, on ? clock.today : null);
  const detail = [
    paperName && test.paperId ? <Link key="p" to={paths.paper(test.paperId, 'study')}>{paperName}</Link> : null,
    test.dueDate ? (test.dueDate < clock.today ? `Was ${clock.date(test.dueDate, { weekday: true })}` : `${clock.date(test.dueDate, { weekday: true })}${when(clock.today, test.dueDate)}`) : 'No date yet',
    weight !== null && `Worth ${weight}%`,
  ].filter(Boolean) as ReactNode[];
  return (
    <Page
      narrow title={test.title} detail={detail.map((d, i) => <span key={i}>{i > 0 && ' · '}{d}</span>)}
      actions={<IconButton icon={IconEdit} label="Edit this test" onClick={() => setOpen({ kind: 'edit' })} />}
    >
      {!test.paperId ? (
        <EmptyState icon={IconStudy} title={`Which ${one} is it for?`} action={<Button variant="primary" onClick={() => setOpen({ kind: 'edit' })}>Choose a {one}</Button>}>Then you can pick what it covers and get a plan.</EmptyState>
      ) : !topics.length ? (
        <EmptyState icon={IconStudy} title="What does it cover?" action={<Button variant="primary" onClick={() => setOpen({ kind: 'covers' })}>Choose what it covers</Button>}>
          Pick the slides, readings and notes that are in it. You get a plan for each day, and see which ones still need cards or questions.
        </EmptyState>
      ) : (
        <div className={styles.sections}>
          <Now test={test} topics={topics} days={days} study={study} questions={questions} clock={clock} onTimed={() => setOpen({ kind: 'timed' })} onEdit={() => setOpen({ kind: 'edit' })} onDone={(id) => toggle(id, true)} />
          {days.length > 0 && (
            <Section title="Day by day">
              <ol className={styles.days}>
                {days.map((d) => (
                  <li key={d.date} className={cx(styles.day, d.date === clock.today && styles.dayNow)}>
                    <span>{clock.relative(d.date)}</span>
                    <div>
                      {d.topics.map((t) => (
                        <label key={t.id} className={cx(styles.tick, t.done && styles.tickDone)}>
                          <input type="checkbox" checked={t.done} onChange={(e) => toggle(t.id, e.target.checked)} />
                          <span>{topics.find((x) => x.id === t.id)!.title}{t.again && <small>Once more, it needs work</small>}</span>
                        </label>
                      ))}
                      {!d.topics.length && <p className={styles.dayText}>{d.timed ? 'Practise under time' : d.last ? 'Go over what went wrong, and rest' : 'Free, or catch up'}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            </Section>
          )}
          <Section title="What it covers" end={<Button size="sm" variant="quiet" icon={IconEdit} onClick={() => setOpen({ kind: 'covers' })}>Change</Button>}>
            <ul className={styles.rows}>
              {topics.map((t) => {
                const item = itemOf(t.id);
                const done = test.prep[t.id];
                const add: MenuItem[] = isDocument(item) ? [
                  { label: 'Write cards', onSelect: () => setOpen({ kind: 'cards', item }) },
                  { label: 'Write questions', onSelect: () => setOpen({ kind: 'questions', item }) },
                  ...(item.type === 'file' || item.type === 'note' ? [{ label: 'Make with AI', onSelect: () => setOpen({ kind: 'make', item }) }] : []),
                ] : [];
                return (
                  <li key={t.id}>
                    <ListRow
                      icon={itemIcon(item)} title={t.title} detail={[done && `Gone over ${lowerDay(clock.relative(done))}`, topicDetail(t)].filter(Boolean).join(' · ')}
                      link={(p) => <Link to={paths.item(item)} {...p} />}
                      trail={
                        <>
                          {t.total > 0 && <LevelWord level={t.level} />}
                          <Menu label={t.title} items={[...add, ...(add.length ? ['line' as const] : []), { label: done ? 'Not gone over yet' : 'Tick off as gone over', onSelect: () => toggle(t.id, !done) }]}><IconButton icon={IconMore} label={`More for ${t.title}`} /></Menu>
                        </>
                      }
                    />
                  </li>
                );
              })}
            </ul>
          </Section>
          <Section title="Practise under time">
            {questions.length ? (
              <div className={styles.form}>
                <p className={styles.quiet}>{plural(questions.length, 'question')} on what it covers. You answer against the clock and see how it went at the end.</p>
                <div><Button onClick={() => setOpen({ kind: 'timed' })}>Set it up</Button></div>
              </div>
            ) : <p className={styles.quiet}>There are no questions on this yet. Add some from the menu beside each one above.</p>}
          </Section>
          {past.length > 0 && (
            <Section title="Past papers">
              <ul className={styles.rows}>
                {past.map((p) => (
                  <li key={p.id}>
                    <ListRow
                      icon={itemIcon(p)} title={p.title} detail={placeLabel(p)} link={(props) => <Link to={paths.item(p)} {...props} />}
                      trail={<Button size="sm" onClick={() => setOpen({ kind: 'style', past: p })}>Make questions like it</Button>}
                    />
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>
      )}
      {open?.kind === 'edit' && <TaskDialog task={test} weight={weight} onClose={close} />}
      {open?.kind === 'covers' && <Covers test={test} study={study} others={others} onClose={close} />}
      {open?.kind === 'timed' && <TimedDialog test={test} questions={questions} onClose={close} />}
      {(open?.kind === 'cards' || open?.kind === 'questions') && <NewSet kind={open.kind} paperId={test.paperId} about={open.item} onClose={close} />}
      {open?.kind === 'make' && <MakeDialog paperId={test.paperId!} items={[open.item]} first="cards" onClose={close} />}
      {open?.kind === 'style' && <Style past={open.past} topics={topics} study={study} paperId={test.paperId!} onClose={close} />}
    </Page>
  );
}

const lowerDay = (s: string) => (/^(Today|Yesterday|Tomorrow)$/.test(s) ? s.toLowerCase() : s);
const when = (today: string, date: string) => {
  const days = daysBetween(today, date);
  return days === 0 ? ', today' : days === 1 ? ', tomorrow' : `, in ${days} days`;
};

/** Today's part of the plan, as one thing to press. */
function Now({ test, topics, days, study, questions, clock, onTimed, onEdit, onDone }: {
  test: Task; topics: Covered[]; days: PrepDay[]; study: Study; questions: string[]; clock: ReturnType<typeof usePlanClock>; onTimed: () => void; onEdit: () => void; onDone: (id: string) => void;
}) {
  const { start } = useAttempts();
  const { toggle } = useTaskActions();
  const paperId = test.paperId!;
  const panel = (small: string, title: string, detail: string, action: ReactNode) => (
    <section className={styles.panel} aria-label="Do this next">
      <h2>{small}</h2>
      <p className={styles.big}>{title}</p>
      {detail && <p className={styles.quiet}>{detail}</p>}
      {action && <div className={styles.buttons}>{action}</div>}
    </section>
  );
  const cards = topics.some((t) => t.cards);
  const allCards = (primary: boolean) => cards && <Link key="cards" to={paths.studyCards({ test: test.id, all: true })} className={buttonClass(primary ? { variant: 'primary' } : {})}>Go over all its cards</Link>;
  if (test.doneAt) return panel('Done', 'This one is behind you', 'Its cards keep coming back when they are due, so it stays with you.', <Button onClick={() => void toggle(test)}>It is not done</Button>);
  if (!test.dueDate) return panel('No date yet', 'When is it?', 'With a date you get a plan for each day before it.', <><Button variant="primary" onClick={onEdit}>Set the date</Button>{allCards(false)}</>);
  if (test.dueDate < clock.today) return panel('It is over', 'How did it go?', 'Tick it off and it leaves your lists. Your mark goes in Grades.', <><Button variant="primary" onClick={() => void toggle(test)}>Tick it off</Button><Button onClick={onEdit}>Change the date</Button></>);
  if (test.dueDate === clock.today) return panel('It is today', 'A light look, then go', 'Nothing new now. Go over what you know, and leave time to get there.', allCards(true));
  const day = days[0]!;
  const starts = day.date === clock.today ? 'Today' : `The plan starts ${lowerDay(clock.relative(day.date))}`;
  const next = day.topics.find((t) => !t.done);
  if (next) {
    const topic = topics.find((t) => t.id === next.id)!;
    const more = day.topics.filter((t) => !t.done).length - 1;
    const practise = topic.questionIds.length > 0 && <Button key="q" variant={topic.cards ? 'secondary' : 'primary'} onClick={() => void start({ paperId, taskId: test.id, questionIds: topic.questionIds })}>Practise {plural(topic.questionIds.length, 'question')}</Button>;
    return panel(
      starts, topic.title, [topicDetail(topic), more > 0 && `${more} more after this`].filter(Boolean).join(' · '),
      <>
        {topic.cards > 0 && <Link to={paths.studyCards({ test: test.id, topic: topic.id, all: true })} className={buttonClass({ variant: 'primary' })}>Go over {plural(topic.cards, 'card')}</Link>}
        {practise}
        <Link to={paths.item({ id: topic.id })} className={buttonClass(topic.total ? {} : { variant: 'primary' })}>Open it</Link>
        <Button variant="quiet" onClick={() => onDone(topic.id)}>Tick it off</Button>
      </>,
    );
  }
  if (day.timed) return panel(starts, 'Practise under time', 'Sit it the way you will on the day.', questions.length ? <Button variant="primary" onClick={onTimed}>Set it up</Button> : allCards(true));
  if (day.last) {
    const ids = new Set(questions);
    const missed = missedQuestions(study.quizzes, study.attempts).filter((q) => ids.has(q.id)).map((q) => q.id);
    return panel(starts, 'Go over what went wrong', 'Nothing new today.', <>{missed.length > 0 && <Button variant="primary" onClick={() => void start({ paperId, taskId: test.id, questionIds: missed })}>Practise the {missed.length} you missed</Button>}{allCards(!missed.length)}</>);
  }
  return panel(starts, day.topics.length ? 'That is today done' : 'Everything is gone over', 'Stop here, or do a little more.', <>{allCards(false)}{questions.length > 0 && <Button onClick={onTimed}>Practise under time</Button>}</>);
}

/** Picks the documents a test is about, week by week. */
function Covers({ test, study, others, onClose }: { test: Task; study: Study; others: Task[]; onClose: () => void }) {
  const db = useDb();
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set(test.coverage));
  const known = new Set(study.items.map((i) => i.id));
  const from = (sources: readonly { itemId: string }[]) => sources.some((s) => known.has(s.itemId));
  const hasDocument = (i: Item) =>
    i.type === 'deck'
      ? from(study.decks.find((d) => d.id === i.deckId)?.sources ?? [])
      : from([...(study.quizzes.find((q) => q.id === i.quizId)?.sources ?? []), ...(study.quizzes.find((q) => q.id === i.quizId)?.questions.flatMap((q) => (q.source ? [q.source] : [])) ?? [])]);
  const items = coverable(study.items, hasDocument);
  const weeks = [...new Set(items.map((i) => i.week))];
  const set = (ids: string[], on: boolean) => setChosen((was) => new Set(on ? [...was, ...ids] : [...was].filter((x) => !ids.includes(x))));
  const save = async () => {
    await db.tasks.update(test.id, { coverage: items.filter((i) => chosen.has(i.id)).map((i) => i.id) });
    onClose();
  };
  return (
    <Dialog open wide onClose={onClose} title="What does it cover?" onSubmit={() => void save()} footer={<><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary">Save</Button></>}>
      {!items.length && <p>There is nothing here to choose yet. Add slides, readings or notes first, and they show up here.</p>}
      {weeks.map((w) => {
        const own = items.filter((i) => i.week === w);
        const all = own.every((i) => chosen.has(i.id));
        return (
          <section key={w ?? 'none'} aria-label={weekLabel(w)}>
            <div className={styles.pickHead}>
              <h3>{weekLabel(w)}</h3>
              {own.length > 1 && <Button size="sm" variant="quiet" aria-label={`${all ? 'Clear' : 'Choose'} all of ${weekLabel(w).toLowerCase()}`} onClick={() => set(own.map((i) => i.id), !all)}>{all ? 'Clear' : 'All'}</Button>}
            </div>
            {own.map((i) => {
              const before = others.find((t) => t.coverage.includes(i.id));
              return (
                <label key={i.id} className={styles.tick}>
                  <input type="checkbox" checked={chosen.has(i.id)} onChange={(e) => set([i.id], e.target.checked)} />
                  <span>{i.title}{before && <small>Also in {before.title}</small>}</span>
                </label>
              );
            })}
          </section>
        );
      })}
    </Dialog>
  );
}

const MINUTES = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180];
function TimedDialog({ test, questions, onClose }: { test: Task; questions: string[]; onClose: () => void }) {
  const { start } = useAttempts();
  const counts = [...new Set([5, 10, 15, 20, 30, 40].filter((n) => n < questions.length).concat(questions.length))];
  const [count, setCount] = useState(counts.find((n) => n >= 10) ?? counts.at(-1)!);
  // About two minutes each is what most short questions get.
  const [minutes, setMinutes] = useState<number | null>(null);
  const time = minutes ?? MINUTES.find((m) => m >= count * 2) ?? 180;
  const begin = () => {
    onClose();
    const picked = shuffled(questions, String(Date.now()), (id) => id).slice(0, count);
    void start({ paperId: test.paperId!, taskId: test.id, minutes: time, questionIds: picked });
  };
  return (
    <Dialog open onClose={onClose} title="Practise under time" onSubmit={begin} footer={<><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary">Start the clock</Button></>}>
      <div className={styles.form}>
        <div className={styles.two}>
          <Select label="Questions" value={String(count)} onChange={(n) => setCount(Number(n))} options={counts.map((n) => ({ value: String(n), label: n === questions.length ? `All ${n}` : String(n) }))} />
          <Select label="Time" value={String(time)} onChange={(n) => setMinutes(Number(n))} options={MINUTES.map((m) => ({ value: String(m), label: `${m} minutes` }))} />
        </div>
        <p className={styles.quiet}>The clock keeps going if you leave, as it would on the day. What you answered is handed in when it runs out.</p>
      </div>
    </Dialog>
  );
}

/** Picks what new questions are about, then opens Make with the past paper as the example to follow. */
function Style({ past, topics, study, paperId, onClose }: { past: Item; topics: Covered[]; study: Study; paperId: string; onClose: () => void }) {
  const from = topics.flatMap((t) => study.items.filter((i) => i.id === t.id && (i.type === 'file' || i.type === 'note')));
  // The ones with the fewest questions first, since those need them most.
  const fewest = [...from].sort((a, b) => count(a) - count(b))[0];
  function count(i: Item) { return topics.find((t) => t.id === i.id)?.questions ?? 0; }
  const [id, setId] = useState(fewest?.id ?? '');
  const [go, setGo] = useState(false);
  const item = from.find((i) => i.id === id);
  if (go && item) return <MakeDialog paperId={paperId} items={[item]} first="quiz" like={past.id} onClose={onClose} />;
  return (
    <Dialog open onClose={onClose} title="Questions like a past paper" onSubmit={() => setGo(true)} footer={<><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={!item}>Continue</Button></>}>
      <div className={styles.form}>
        <p>AI writes new questions about one of the things this test covers, in the style of {past.title}.</p>
        {from.length ? <Select label="About" value={id} onChange={setId} options={from.map((i) => ({ value: i.id, label: i.title }))} /> : <p className={styles.quiet}>Nothing this test covers has words to read. Add a file or a note to it first.</p>}
      </div>
    </Dialog>
  );
}
