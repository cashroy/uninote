import { addDays, type ClassRecord, type DateString, type EventRecord, startOfWeek, type Task, termMoment } from '@uninote/core';
import { Button, cx, IconCheck, PaperDot } from '@uninote/ui';
import { type CSSProperties, useState } from 'react';
import { useLibrary } from '../../data';
import { ClassDialog, className } from './ClassDialog';
import { showSpan, showTime, type usePlanClock } from './clock';
import { daysOf } from './day';
import { EventDialog } from './EventDialog';
import { dayName } from './repeat';
import { TaskDialog } from './TaskDialog';
import { lanes } from './timetable';
import styles from './week.module.css';
import type { Plan } from './usePlan';

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
type Block = { key: string; start: number; end: number } & ({ slot: ClassRecord } | { event: EventRecord });

/**
 * A week of classes, events and deadlines. The same list for everyone: a computer places it on a grid of
 * hours, a phone shows it day by day, and a screen reader reads each day in order.
 */
export function WeekView({ plan, clock, date, onAddClass, onPickDay }: {
  plan: Plan; clock: ReturnType<typeof usePlanClock>; date: DateString; onAddClass: () => void; onPickDay: (date: DateString) => void;
}) {
  const { terms, term } = useLibrary();
  const [open, setOpen] = useState<{ slot: ClassRecord } | { event: EventRecord } | { task: Task } | null>(null);
  const monday = startOfWeek(date);
  const all = daysOf([0, 1, 2, 3, 4, 5, 6].map((i) => addDays(monday, i)), plan, terms, term);
  // The weekend only takes room when something is on.
  const weekend = all.slice(5).some((d) => d.tasks.length || d.coming.length || d.events.length || d.classes.length) || date > addDays(monday, 4);
  const days = weekend ? all : all.slice(0, 5);
  const moment = term && termMoment(term, monday);

  const timed = days.map((d) => lanes<Block>([
    ...d.classes.map((slot) => ({ key: slot.id, slot, start: minutes(slot.startTime), end: minutes(slot.endTime) })),
    ...d.events.filter((e) => e.startTime && e.startDate === d.date && e.endDate === d.date)
      .map((event) => ({ key: event.id, event, start: minutes(event.startTime!), end: Math.max(minutes(event.startTime!) + 30, minutes(event.endTime ?? event.startTime!)) })),
  ]));
  const blocks = timed.flat();
  const first = Math.floor(Math.min(8 * 60, ...blocks.map((b) => b.start)) / 60);
  const last = Math.ceil(Math.max(17 * 60, ...blocks.map((b) => b.end)) / 60);
  const hours = Array.from({ length: last - first }, (_, i) => first + i);
  const nowAt = minutes(clock.time);

  return (
    <>
      <p className={styles.when}>
        {moment?.state === 'teaching' ? `Week ${moment.week} of ${term!.weekCount}` : moment?.state === 'break' ? `${moment.label || 'Break'}: no classes` : moment ? 'Outside your term: no classes' : 'Set which week it is in Settings, and breaks and week numbers will show.'}
      </p>
      <div className={styles.week} style={{ '--days': days.length, '--hours': hours.length } as CSSProperties}>
        <div className={styles.hours} aria-hidden>
          {hours.map((h) => <span key={h}>{showTime(`${String(h).padStart(2, '0')}:00`).replace(':00', '')}</span>)}
        </div>
        {days.map((d, i) => {
          const isToday = d.date === clock.today;
          const allDay = d.events.filter((e) => !timed[i]!.some((b) => 'event' in b && b.event.id === e.id));
          const empty = !d.tasks.length && !d.coming.length && !d.events.length && !d.classes.length;
          return (
            <section key={d.date} className={cx(styles.day, isToday && styles.today)} aria-labelledby={`day-${d.date}`}>
              <h3 id={`day-${d.date}`}>
                <span className={styles.short} aria-hidden>{dayName(i + 1).slice(0, 3)}</span>
                <span className={styles.long}>{dayName(i + 1)}</span>{' '}
                <span className={styles.number}>{Number(d.date.slice(8))}</span>
                {isToday && <span className="u-hidden">, today</span>}
              </h3>
              <ul className={styles.due}>
                {allDay.map((e) => (
                  <li key={e.id}><button type="button" onClick={() => setOpen({ event: e })}><span>{e.title}</span></button></li>
                ))}
                {d.tasks.map((t) => {
                  const paper = plan.paperOf(t.paperId);
                  return (
                    <li key={t.id}>
                      <button type="button" className={cx(!!t.doneAt && styles.finished)} onClick={() => setOpen({ task: t })}>
                        {t.doneAt ? <IconCheck aria-hidden /> : <PaperDot colour={paper?.colour ?? 'slate'} />}
                        <span>{t.title}<small>{t.doneAt ? 'Done' : t.dueTime ? `Due ${showTime(t.dueTime)}` : 'Due'}{paper && <span className={styles.name}>, {paper.name}</span>}</small></span>
                      </button>
                    </li>
                  );
                })}
                {d.coming.map((t) => (
                  <li key={t.id}><button type="button" className={styles.coming} onClick={() => setOpen({ task: t })}><span>{t.title}<small>Repeats</small></span></button></li>
                ))}
              </ul>
              <ul className={styles.grid}>
                {isToday && nowAt >= first * 60 && nowAt < last * 60 && <li aria-hidden className={styles.now} style={{ '--at': nowAt - first * 60 } as CSSProperties} />}
                {timed[i]!.map((b) => {
                  const of = 'slot' in b ? b.slot : b.event;
                  const paper = plan.paperOf(of.paperId);
                  const name = 'slot' in b ? className(b.slot) : b.event.title;
                  return (
                    <li key={b.key} style={{ '--at': b.start - first * 60, '--long': b.end - b.start, '--lane': b.lane, '--of': b.of, '--dot': `var(--paper-${paper?.colour ?? 'slate'})` } as CSSProperties}>
                      <button type="button" onClick={() => setOpen('slot' in b ? { slot: b.slot } : { event: b.event })}>
                        <strong>{paper ? paper.name : name}</strong>
                        {(paper || of.location) && <span>{[paper && name, of.location].filter(Boolean).join(', ')}</span>}
                        <span>{'slot' in b ? showSpan(b.slot.startTime, b.slot.endTime) : showSpan(b.event.startTime!, b.event.endTime)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {empty && <p className={styles.nothing}>Nothing on</p>}
            </section>
          );
        })}
      </div>
      {!plan.classes.length && (
        <div className={styles.hint}>
          <p><strong>Add your classes.</strong> They repeat each week, and stop in breaks.</p>
          <Button onClick={onAddClass}>New class</Button>
        </div>
      )}
      {!weekend && <button type="button" className={cx('u-button u-button--quiet u-button--sm', styles.weekend)} onClick={() => onPickDay(addDays(monday, 5))}>Show the weekend</button>}
      {open && 'slot' in open && <ClassDialog slot={open.slot} onClose={() => setOpen(null)} />}
      {open && 'event' in open && <EventDialog event={open.event} onClose={() => setOpen(null)} />}
      {open && 'task' in open && <TaskDialog task={open.task} weight={plan.weightOf(open.task.id)} onClose={() => setOpen(null)} />}
    </>
  );
}
