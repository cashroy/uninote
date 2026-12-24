import { addDays, dueInstant, instantOf, type Task, termMoment } from '@uninote/core';
import { Button, cx, EmptyState, IconAdd, IconPapers, IconTime, ListRow, PaperDot } from '@uninote/ui';
import { type ReactNode, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { TODAY } from '../../app/features';
import { Extra } from '../../app/lazy';
import { Page } from '../../app/Page';
import { paths } from '../../app/paths';
import { useLibrary, useWords } from '../../data';
import { PaperDialog } from '../papers/PaperDialog';
import AddTask from '../plan/AddTask';
import { ClassDialog, className } from '../plan/ClassDialog';
import { countdown, showSpan, usePlanClock, zoneName } from '../plan/clock';
import { EventRow, TaskRow } from '../plan/TaskRow';
import { byDue, groupPlan, isLate, suggest } from '../plan/tasks';
import { classesOn, nextClass } from '../plan/timetable';
import { lower, type Plan, usePlan, useTaskActions } from '../plan/usePlan';
import { InstallHint } from './InstallHint';
import styles from './today.module.css';

type Clock = ReturnType<typeof usePlanClock>;
const SHOWN = 6;

export default function TodayPage() {
  const { papers, term } = useLibrary();
  const { one, many, Many } = useWords();
  const plan = usePlan();
  const clock = usePlanClock();
  const [adding, setAdding] = useState<'paper' | 'task' | 'class' | null>(null);
  const moment = term && termMoment(term, clock.today);
  const when = moment?.state === 'teaching' ? `Week ${moment.week}` : moment?.state === 'break' ? moment.label || 'Break' : '';
  const first = plan && suggest(plan.tasks, plan.weightOf, clock.now, clock.zone);
  // A dated piece of work is worth picking out. One undated to-do is only a list of one.
  const pick = first?.dueDate ? first : null;
  return (
    <Page
      narrow title="Today" detail={[clock.date(clock.today, { weekday: true }), when].filter(Boolean).join(' · ')}
      actions={papers.length > 0 && <Button icon={IconAdd} onClick={() => setAdding('task')}>Add task</Button>}
    >
      <InstallHint />
      {clock.away && papers.length > 0 && <p className={styles.nothing} style={{ marginBottom: 16 }}>Times are on {zoneName(clock.zone)}’s clock, where it is {clock.time} now.</p>}
      {!papers.length ? (
        <EmptyState icon={IconPapers} title={`Add your ${many}`} action={<Button variant="primary" onClick={() => setAdding('paper')}>Add a {one}</Button>}>
          Each {one} gets its own space for files, notes and study, week by week.
        </EmptyState>
      ) : plan && (
        <>
          {pick && <First task={pick} plan={plan} clock={clock} />}
          <Classes plan={plan} clock={clock} onAdd={() => setAdding('class')} />
          <Due plan={plan} clock={clock} leaveOut={pick} />
          {TODAY.map((load, i) => <Extra key={i} load={load} />)}
          <section className={styles.section}>
            <div className={styles.head}><h2>{Many}</h2></div>
            <ul className={styles.rows}>
              {papers.map((p) => (
                <li key={p.id}>
                  <ListRow title={p.name} detail={p.title} lead={<PaperDot colour={p.colour} />} link={(props) => <Link to={paths.paper(p.id)} {...props} />} />
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
      <PaperDialog open={adding === 'paper'} onClose={() => setAdding(null)} />
      {adding === 'task' && <AddTask paperId={null} onClose={() => setAdding(null)} />}
      {adding === 'class' && <ClassDialog onClose={() => setAdding(null)} />}
    </Page>
  );
}

/** `Due tomorrow`, `Due in 3 hours`, `Was due Friday` */
function dueWords(task: Task, clock: Clock): string {
  if (!task.dueDate) return '';
  if (isLate(task, clock.now, clock.zone)) return `Was due ${lower(clock.relative(task.dueDate))}`;
  const soon = task.dueTime && countdown(task.dueDate, task.dueTime, clock.zone, clock.now);
  if (soon) return `Due ${soon}`;
  const days = Math.floor((dueInstant(task.dueDate, null, clock.zone) - clock.now) / 86_400_000);
  return days > 1 ? `Due ${lower(clock.relative(task.dueDate))}, in ${days} days` : `Due ${lower(clock.relative(task.dueDate))}`;
}

function First({ task, plan, clock }: { task: Task; plan: Plan; clock: Clock }) {
  const navigate = useNavigate();
  const { toggle } = useTaskActions();
  const paper = plan.paperOf(task.paperId);
  const weight = plan.weightOf(task.id);
  const why: ReactNode[] = [paper && <span key="p"><PaperDot colour={paper.colour} />{paper.name}</span>, dueWords(task, clock), weight !== null && `worth ${weight}%`].filter(Boolean) as ReactNode[];
  return (
    <section className={styles.first} aria-labelledby="first-title">
      <h2 id="first-title">Start with</h2>
      <div>
        <p className={styles.name}><Link to={paths.task(task.id)}>{task.title}</Link></p>
        <p className={styles.why}>{why.map((w, i) => <span key={i}>{i > 0 && '· '}{w}</span>)}</p>
      </div>
      <div className={styles.buttons}>
        <Button variant="primary" icon={IconTime} onClick={() => void navigate(paths.focusOn(task.id))}>Focus on this</Button>
        <Button onClick={() => void toggle(task)}>It is done</Button>
      </div>
    </section>
  );
}

function Classes({ plan, clock, onAdd }: { plan: Plan; clock: Clock; onAdd: () => void }) {
  const { terms, term } = useLibrary();
  const next = nextClass(plan.classes, clock.now, clock.today, clock.zone, terms, term);
  const today = classesOn(plan.classes, clock.today, terms, term);
  // Once today's are over, the next day with classes is what matters.
  const date = !next || (today.length && next.date === clock.today) ? clock.today : next.date;
  const list = date === clock.today ? today : classesOn(plan.classes, date, terms, term);
  const label = date === clock.today ? 'Classes today' : `Next classes, ${lower(clock.relative(date))}`;
  return (
    <section className={styles.section} aria-labelledby="classes-title">
      <div className={styles.head}>
        <h2 id="classes-title">{plan.classes.length ? label : 'Classes'}</h2>
        {plan.classes.length > 0 && <Link to={`${paths.plan}?view=week`}>Timetable</Link>}
      </div>
      {!plan.classes.length ? (
        <div>
          <p className={styles.nothing} style={{ marginBottom: 12 }}>Add your weekly classes and the next one shows here.</p>
          <Button onClick={onAdd}>Add a class</Button>
        </div>
      ) : !list.length ? <p className={styles.nothing}>No classes in the next two weeks.</p> : (
        <ul className={styles.classes}>
          {list.map((c) => {
            const paper = plan.paperOf(c.paperId);
            const isNext = next?.slot.id === c.id && next.date === date;
            const on = isNext && next.startsAt <= clock.now;
            const over = instantOf(date, c.endTime, clock.zone) <= clock.now;
            return (
              <li key={c.id} className={cx(isNext && styles.now, over && styles.over)}>
                <span>{showSpan(c.startTime, c.endTime)}</span>
                <span>
                  <strong>{paper && <PaperDot colour={paper.colour} />}{paper?.name ?? className(c)}</strong>
                  <small>{[paper && className(c), c.location].filter(Boolean).join(', ')}</small>
                </span>
                <span className={styles.soon}>{on ? 'Now' : over ? 'Over' : isNext ? countdown(date, c.startTime, clock.zone, clock.now) ?? '' : ''}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Due({ plan, clock, leaveOut }: { plan: Plan; clock: Clock; leaveOut: Task | null }) {
  const soon = addDays(clock.today, 7);
  const tasks = plan.tasks.filter((t) => t.id !== leaveOut?.id && !t.doneAt && t.dueDate && t.dueDate <= soon).sort(byDue);
  const events = plan.events.filter((e) => e.startDate <= soon);
  const entries = groupPlan(tasks, events, clock.now, clock.today, clock.zone).flatMap((g) => g.entries);
  const someday = plan.tasks.filter((t) => !t.doneAt && !t.dueDate).length;
  const later = plan.tasks.filter((t) => !t.doneAt && t.dueDate && t.dueDate > soon && t.id !== leaveOut?.id).length;
  const rest = [later && `${later} later`, someday && `${someday} with no date`].filter(Boolean).join(' and ');
  return (
    <section className={styles.section} aria-labelledby="due-title">
      <div className={styles.head}>
        <h2 id="due-title">{leaveOut ? 'Also in the next 7 days' : 'Next 7 days'}</h2>
        <Link to={paths.plan}>{entries.length > SHOWN ? `All ${entries.length}` : 'Open plan'}</Link>
      </div>
      {entries.length ? (
        <ul className={styles.rows}>
          {entries.slice(0, SHOWN).map((e) => e.type === 'task' ? <TaskRow key={e.task.id} task={e.task} plan={plan} clock={clock} /> : <EventRow key={e.event.id} event={e.event} plan={plan} clock={clock} />)}
        </ul>
      ) : (
        <p className={styles.nothing}>{leaveOut ? 'Nothing else.' : plan.tasks.length ? 'Nothing due.' : 'Nothing due yet. Add a deadline, or bring them in from Moodle in Settings.'}{rest && ` You have ${rest}.`}</p>
      )}
    </section>
  );
}
