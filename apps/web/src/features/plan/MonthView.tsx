import { addDays, type DateString, daysBetween, startOfWeek, weekday } from '@uninote/core';
import { cx, PaperDot } from '@uninote/ui';
import { type KeyboardEvent, useEffect, useRef } from 'react';
import { useLibrary } from '../../data';
import { showSpan, type usePlanClock } from './clock';
import { className } from './ClassDialog';
import { daysOf } from './day';
import { addMonths, dayName } from './repeat';
import { EventRow, TaskRow } from './TaskRow';
import styles from './month.module.css';
import type { Plan } from './usePlan';

const SHOWN = 3;

/** A month of deadlines and events. Choosing a day lists it underneath, classes too. */
export function MonthView({ plan, clock, date, onPick }: { plan: Plan; clock: ReturnType<typeof usePlanClock>; date: DateString; onPick: (date: DateString) => void }) {
  const { terms, term } = useLibrary();
  const grid = useRef<HTMLDivElement>(null);
  const first = startOfWeek(`${date.slice(0, 7)}-01`);
  const lastDay = addDays(addMonths(`${date.slice(0, 7)}-01`, 1), -1);
  const count = daysBetween(first, addDays(startOfWeek(lastDay), 6)) + 1;
  const days = daysOf(Array.from({ length: count }, (_, i) => addDays(first, i)), plan, terms, term);
  const picked = days.find((d) => d.date === date)!;

  // Focus follows the arrow keys once the new day is on the screen, which may be in another month.
  const byKey = useRef(false);
  useEffect(() => {
    if (byKey.current) grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
    byKey.current = false;
  }, [date]);
  const onKeyDown = (e: KeyboardEvent) => {
    const to = {
      ArrowLeft: addDays(date, -1), ArrowRight: addDays(date, 1), ArrowUp: addDays(date, -7), ArrowDown: addDays(date, 7),
      Home: startOfWeek(date), End: addDays(startOfWeek(date), 6), PageUp: addMonths(date, -1), PageDown: addMonths(date, 1),
    }[e.key];
    if (!to) return;
    e.preventDefault();
    byKey.current = true;
    onPick(to);
  };
  return (
    <>
      <div className={styles.names} aria-hidden>{[1, 2, 3, 4, 5, 6, 7].map((d) => <span key={d}>{dayName(d).slice(0, 3)}</span>)}</div>
      {/* One stop for the Tab key. The arrow keys move between days. */}
      <div ref={grid} role="toolbar" aria-label="Days. Use the arrow keys to move." className={styles.month} onKeyDown={onKeyDown}>
        {days.map((d) => {
          const entries = [
            ...d.events.map((e) => ({ id: e.id, title: e.title, colour: plan.paperOf(e.paperId)?.colour, done: false })),
            ...d.tasks.map((t) => ({ id: t.id, title: t.title, colour: plan.paperOf(t.paperId)?.colour, done: !!t.doneAt })),
            ...d.coming.map((t) => ({ id: `${t.id}+`, title: t.title, colour: plan.paperOf(t.paperId)?.colour, done: false })),
          ];
          return (
            <button
              key={d.date} type="button" tabIndex={d.date === date ? 0 : -1} aria-pressed={d.date === date}
              className={cx(d.date.slice(0, 7) !== date.slice(0, 7) && styles.outside, d.date === clock.today && styles.today)} onClick={() => onPick(d.date)}
            >
              <span className={styles.number} aria-hidden>{Number(d.date.slice(8))}</span>
              <span className="u-hidden">{dayName(weekday(d.date))} {clock.date(d.date)}{d.date === clock.today && ', today'}{entries.length > 0 && ': '}</span>
              {entries.slice(0, SHOWN).map((e) => (
                <span key={e.id} className={cx(styles.entry, e.done && styles.done)}><PaperDot colour={e.colour ?? 'slate'} /><span>{e.title}{e.done && <span className="u-hidden"> done</span>}</span>{' '}</span>
              ))}
              {entries.length > SHOWN && <span className={styles.rest}>{entries.length - SHOWN} more</span>}
            </button>
          );
        })}
      </div>
      <section className={styles.picked} aria-labelledby="picked-day">
        <h2 id="picked-day">{clock.date(date, { weekday: true })}</h2>
        {picked.tasks.length || picked.events.length || picked.classes.length || picked.coming.length ? (
          <>
            {picked.classes.length > 0 && (
              <ul className={styles.classes}>
                {picked.classes.map((c) => {
                  const paper = plan.paperOf(c.paperId);
                  return <li key={c.id}><span>{showSpan(c.startTime, c.endTime)}</span> {paper && <PaperDot colour={paper.colour} />} {[paper?.name, className(c)].filter(Boolean).join(' ')}{c.location && `, ${c.location}`}</li>;
                })}
              </ul>
            )}
            <ul>
              {picked.events.map((e) => <EventRow key={e.id} event={e} plan={plan} clock={clock} sameDay />)}
              {picked.tasks.map((t) => <TaskRow key={t.id} task={t} plan={plan} clock={clock} sameDay />)}
            </ul>
            {picked.coming.length > 0 && <p className={styles.coming}>Repeats on this day: {picked.coming.map((t) => t.title).join(', ')}</p>}
          </>
        ) : <p className={styles.coming}>Nothing on this day.</p>}
      </section>
    </>
  );
}
