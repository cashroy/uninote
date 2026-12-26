import { addDays, type EventRecord, type Task } from '@uninote/core';
import { cx, IconButton, IconDelete, IconEdit, IconMore, IconNext, IconPlan, IconRepeat, IconTime, ListRow, Menu, type MenuItem, PaperDot } from '@uninote/ui';
import { type ReactNode, useState } from 'react';
import { useNavigate } from 'react-router';
import { paths } from '../../app/paths';
import { showSpan, showTime, type usePlanClock } from './clock';
import { EventDialog } from './EventDialog';
import { describeRepeat } from './repeat';
import { TaskDialog } from './TaskDialog';
import { isLate, kindLabel } from './tasks';
import styles from './plan.module.css';
import { type Plan, useTaskActions } from './usePlan';

type Clock = ReturnType<typeof usePlanClock>;

/** `Fri 19 Mar, 5:00 pm`, or just the time when the day is clear from what is around it. */
export function dueText(task: Pick<Task, 'dueDate' | 'dueTime'>, clock: Pick<Clock, 'relative'>, sameDay = false): string {
  if (!task.dueDate) return '';
  const time = task.dueTime && showTime(task.dueTime);
  return sameDay ? (time ?? '') : [clock.relative(task.dueDate), time].filter(Boolean).join(', ');
}

/** A task with its tick box. Pressing its name opens the details. */
export function TaskRow({ task, plan, clock, sameDay }: { task: Task; plan: Plan; clock: Clock; sameDay?: boolean }) {
  const navigate = useNavigate();
  const actions = useTaskActions();
  const [open, setOpen] = useState(false);
  const paper = plan.paperOf(task.paperId);
  const weight = plan.weightOf(task.id);
  const late = isLate(task, clock.now, clock.zone);
  const due = dueText(task, clock, sameDay && !late);
  const detail: ReactNode[] = [
    paper && <span key="p" className={styles.paper}><PaperDot colour={paper.colour} />{paper.name}</span>,
    task.kind !== 'todo' && kindLabel(task.kind), weight !== null && `${weight}%`,
    task.repeat && <span key="r" className={styles.paper}><IconRepeat aria-hidden />{describeRepeat(task.repeat, (d) => clock.date(d))}</span>,
    task.imported?.missing && 'Not in your calendar any more',
  ].filter(Boolean) as ReactNode[];
  const items: MenuItem[] = [
    { label: 'Edit', icon: IconEdit, onSelect: () => setOpen(true) },
    ...(task.doneAt ? [] : [
      { label: 'Focus on this', icon: IconTime, onSelect: () => void navigate(paths.focusOn(task.id)) },
      ...(task.dueDate !== addDays(clock.today, 1) ? [{ label: 'Move to tomorrow', icon: IconPlan, onSelect: () => void actions.move(task, addDays(clock.today, 1)) }] : []),
      ...(task.repeat ? [{ label: 'Skip to the next one', icon: IconNext, onSelect: () => void actions.skip(task) }] : []),
    ]),
    'line',
    { label: 'Delete', icon: IconDelete, onSelect: () => void actions.remove(task) },
  ];
  return (
    <li className={cx(styles.row, !!task.doneAt && styles.done)}>
      <ListRow
        lead={<label className={styles.tick}><input type="checkbox" checked={!!task.doneAt} aria-label={`${task.title}, done`} onChange={() => void actions.toggle(task)} /></label>}
        title={task.title} onClick={() => setOpen(true)}
        detail={detail.length ? <span className={styles.detail}>{detail.map((d, i) => <span key={i}>{d}</span>)}</span> : undefined}
        trail={
          <>
            {due && <span className={cx(styles.due, late && styles.late)}>{late && !sameDay ? <span className="u-hidden">Overdue: </span> : null}{due}</span>}
            <Menu label={`${task.title} options`} items={items}><IconButton icon={IconMore} label={`More for ${task.title}`} /></Menu>
          </>
        }
      />
      {open && <TaskDialog task={task} weight={weight} onClose={() => setOpen(false)} />}
    </li>
  );
}

/** Something that happens, with nothing to tick. */
export function EventRow({ event, plan, clock, sameDay }: { event: EventRecord; plan: Plan; clock: Clock; sameDay?: boolean }) {
  const [open, setOpen] = useState(false);
  const paper = plan.paperOf(event.paperId);
  const when = event.startTime ? showSpan(event.startTime, event.endDate === event.startDate ? event.endTime : null) : 'All day';
  const days = event.endDate !== event.startDate && `until ${clock.date(event.endDate, { weekday: true })}`;
  const detail = [
    paper && <span className={styles.paper}><PaperDot colour={paper.colour} />{paper.name}</span>, event.location, days,
    event.imported?.missing && 'Not in your calendar any more',
  ].filter(Boolean);
  return (
    <li className={styles.row}>
      <ListRow
        lead={<span className={styles.tick}><IconPlan /></span>} title={event.title} onClick={() => setOpen(true)}
        detail={detail.length ? <span className={styles.detail}>{detail.map((d, i) => <span key={i}>{d}</span>)}</span> : undefined}
        trail={<span className={styles.due}>{sameDay ? when : `${clock.relative(event.startDate)}, ${when.toLowerCase()}`}</span>}
      />
      {open && <EventDialog event={event} onClose={() => setOpen(false)} />}
    </li>
  );
}
