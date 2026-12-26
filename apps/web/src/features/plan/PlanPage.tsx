import { addDays, type DateString, isDateString, startOfWeek } from '@uninote/core';
import {
  Button, EmptyState, IconBack, IconButton, IconDown, IconDownload, IconLink, IconMore, IconNext, IconPlan, IconTime, IconUpload, Menu, SegmentedControl, Select, useToast,
} from '@uninote/ui';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Page } from '../../app/Page';
import { paths } from '../../app/paths';
import { useLibrary, useWords } from '../../data';
import { saveCalendar } from './calendar/save';
import { ClassDialog } from './ClassDialog';
import { usePlanClock, zoneName } from './clock';
import { EventDialog } from './EventDialog';
import { MonthView } from './MonthView';
import { addMonths } from './repeat';
import { QuickAddForm } from './QuickAddForm';
import { TaskDialog } from './TaskDialog';
import { EventRow, TaskRow } from './TaskRow';
import { groupPlan } from './tasks';
import styles from './plan.module.css';
import { type Plan, usePlan } from './usePlan';
import { WeekView } from './WeekView';

type View = 'list' | 'week' | 'month';
const VIEWS: { value: View; label: string }[] = [{ value: 'list', label: 'List' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }];
const isView = (v: string | null): v is View => VIEWS.some((o) => o.value === v);

export default function PlanPage() {
  const plan = usePlan();
  const clock = usePlanClock();
  const { term, terms, papers } = useLibrary();
  const { many } = useWords();
  const navigate = useNavigate();
  const toast = useToast();
  const [query, setQuery] = useSearchParams();
  const [adding, setAdding] = useState<'class' | 'event' | null>(null);
  const [paper, setPaper] = useState('');
  const asked = query.get('view');
  const view: View = isView(asked) ? asked : 'list';
  const day = query.get('date');
  const date: DateString = day && isDateString(day) ? day : clock.today;
  const go = (next: { view?: View; date?: DateString; task?: null }) => {
    const q = new URLSearchParams(query);
    for (const [k, v] of Object.entries(next)) if (v === null) q.delete(k); else q.set(k, v);
    setQuery(q, { replace: true, preventScrollReset: true });
  };
  const filtered = useMemo(() => {
    if (!plan || !paper) return plan;
    const own = <R extends { paperId: string | null }>(list: R[]) => list.filter((r) => r.paperId === paper);
    return { ...plan, tasks: own(plan.tasks), events: own(plan.events), classes: own(plan.classes) };
  }, [plan, paper]);
  const openTask = plan?.tasks.find((t) => t.id === query.get('task'));

  // The arrows move by what is shown.
  const step = (by: 1 | -1) => go({ date: view === 'week' ? addDays(date, 7 * by) : addMonths(date, by) });
  const label = view === 'week'
    ? `${clock.date(startOfWeek(date))} to ${clock.date(addDays(startOfWeek(date), 6))}`
    : new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(Date.parse(`${date}T00:00:00Z`));

  const download = () => {
    if (!plan) return;
    saveCalendar({ ...plan, papers, terms, term, zone: clock.zone, today: clock.today, now: Date.now() });
    toast({ text: 'Calendar file saved. Other calendar apps can open it.' });
  };

  return (
    <Page
      title="Plan"
      actions={
        <>
          <SegmentedControl label="View" options={VIEWS} value={view} onChange={(v) => go({ view: v })} />
          <Menu
            label="Plan options"
            items={[
              { label: 'New class', icon: IconTime, onSelect: () => setAdding('class') },
              { label: 'New event', icon: IconPlan, onSelect: () => setAdding('event') },
              'line',
              { label: 'Connect Moodle', icon: IconLink, onSelect: () => void navigate(paths.settings('calendar')) },
              { label: 'Add a calendar file', icon: IconUpload, onSelect: () => void navigate(paths.settings('calendar')) },
              { label: 'Save as a calendar file', icon: IconDownload, onSelect: download },
            ]}
          >
            <IconButton icon={IconMore} label="More" />
          </Menu>
        </>
      }
    >
      <QuickAddForm primary paperId={paper || null} />
      {clock.away && <p className={styles.away}>Times are on {zoneName(clock.zone)}’s clock, where it is {clock.time} now. Yours is different.</p>}
      {plan && filtered && (
        <>
          <div className={styles.bar}>
            {view === 'list' ? <span /> : (
              <div className={styles.moves}>
                <IconButton icon={IconBack} label={view === 'week' ? 'Week before' : 'Month before'} onClick={() => step(-1)} />
                <IconButton icon={IconNext} label={view === 'week' ? 'Week after' : 'Month after'} onClick={() => step(1)} />
                <h2 aria-live="polite">{label}</h2>
                {(view === 'week' ? startOfWeek(date) !== startOfWeek(clock.today) : date.slice(0, 7) !== clock.today.slice(0, 7)) && (
                  <Button size="sm" onClick={() => go({ date: clock.today })}>Today</Button>
                )}
              </div>
            )}
            {papers.length > 1 && (
              <Select label="Show" hideLabel options={[{ value: '', label: `All ${many}` }, ...papers.map((p) => ({ value: p.id, label: p.name }))]} value={paper} onChange={setPaper} />
            )}
          </div>
          {view === 'list' && <ListView plan={filtered} clock={clock} filtered={!!paper} />}
          {view === 'week' && <WeekView plan={filtered} clock={clock} date={date} onAddClass={() => setAdding('class')} onPickDay={(d) => go({ date: d })} />}
          {view === 'month' && <MonthView plan={filtered} clock={clock} date={date} onPick={(d) => go({ date: d })} />}
        </>
      )}
      {adding === 'class' && <ClassDialog onClose={() => setAdding(null)} />}
      {adding === 'event' && <EventDialog onClose={() => setAdding(null)} />}
      {plan && openTask && <TaskDialog key={openTask.id} task={openTask} weight={plan.weightOf(openTask.id)} onClose={() => go({ task: null })} />}
    </Page>
  );
}

const DONE_SHOWN = 50;

function ListView({ plan, clock, filtered }: { plan: Plan; clock: ReturnType<typeof usePlanClock>; filtered: boolean }) {
  const navigate = useNavigate();
  const groups = groupPlan(plan.tasks, plan.events, clock.now, clock.today, clock.zone);
  const done = plan.tasks.filter((t) => t.doneAt).sort((a, b) => b.doneAt! - a.doneAt!);
  const [showDone, setShowDone] = useState(false);
  useEffect(() => {
    if (!done.length) setShowDone(false);
  }, [done.length]);
  return (
    <>
      {!groups.length && (
        <EmptyState
          icon={IconPlan} title={done.length ? 'Nothing left to do' : filtered ? 'Nothing here yet' : 'Nothing planned yet'}
          action={!filtered && <Button icon={IconLink} onClick={() => void navigate(paths.settings('calendar'))}>Connect Moodle</Button>}
        >
          {done.length ? 'Add what comes next in the line above.' : 'Type a deadline or a to-do in the line above, such as “essay due Fri 5pm”. Or bring in your dates from Moodle.'}
        </EmptyState>
      )}
      {groups.map((g) => (
        <section key={g.id} className={styles.group} aria-labelledby={`plan-${g.id}`}>
          <h2 id={`plan-${g.id}`}>{g.label}<span className={styles.count}>{g.entries.length}</span></h2>
          <ul>
            {g.entries.map((e) =>
              e.type === 'task' ? <TaskRow key={e.task.id} task={e.task} plan={plan} clock={clock} sameDay={g.id === 'today' || g.id === 'tomorrow'} />
              : <EventRow key={e.event.id} event={e.event} plan={plan} clock={clock} sameDay={g.id === 'tomorrow' || (g.id === 'today' && e.event.startDate === clock.today)} />)}
          </ul>
        </section>
      ))}
      {done.length > 0 && (
        <section className={styles.group}>
          <h2>
            <button type="button" className={styles.fold} aria-expanded={showDone} onClick={() => setShowDone(!showDone)}>
              <IconDown />Done<span className={styles.count}>{done.length}</span>
            </button>
          </h2>
          {showDone && <ul>{done.slice(0, DONE_SHOWN).map((t) => <TaskRow key={t.id} task={t} plan={plan} clock={clock} />)}</ul>}
          {showDone && done.length > DONE_SHOWN && <p className={styles.note}>The latest {DONE_SHOWN} are shown.</p>}
        </section>
      )}
    </>
  );
}
