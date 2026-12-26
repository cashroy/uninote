import type { SharedClass, SharedPaper, SharedWork } from '@uninote/core/share';
import type { Shared } from '@uninote/core/share';
import { Button } from '@uninote/ui';
import { useState } from 'react';
import { useDates } from '../../data';
import { MarkdownView } from '../notes/MarkdownView';
import { showTime } from '../plan/clock';
import styles from './sharing.module.css';

const AT_ONCE = 50;
const KINDS: Record<NonNullable<SharedWork['kind']>, string> = { assignment: 'Assignment', test: 'Test', exam: 'Exam' };
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const CLASSES: Record<SharedClass['kind'], string> = { lecture: 'Lecture', lab: 'Lab', tutorial: 'Tutorial', workshop: 'Workshop', other: 'Class' };

/** All of a copy, the same before it is shared and after it is opened. */
export function Preview({ copy }: { copy: Shared }) {
  if (copy.kind === 'note') return <MarkdownView body={copy.body} />;
  if (copy.kind === 'deck') return <Cards cards={copy.cards} />;
  return <Setup copy={copy} />;
}

function Cards({ cards }: { cards: { front: string; back: string }[] }) {
  const [shown, setShown] = useState(AT_ONCE);
  return (
    <>
      <ol className={styles.cards}>
        {cards.slice(0, shown).map((c, i) => <li key={i}><MarkdownView body={c.front} className={styles.front} /><MarkdownView body={c.back} /></li>)}
      </ol>
      {cards.length > shown && <Button onClick={() => setShown(shown + AT_ONCE)}>Show more. {cards.length - shown} to go</Button>}
    </>
  );
}

function Setup({ copy }: { copy: SharedPaper }) {
  const { date } = useDates();
  const { term, work, classes } = copy;
  const total = work.reduce((sum, w) => sum + (w.weight ?? 0), 0);
  return (
    <div className={styles.setup}>
      <dl>
        <div><dt>Name</dt><dd>{copy.title}</dd></div>
        {copy.about && <div><dt>Full title</dt><dd>{copy.about}</dd></div>}
        {term && <div><dt>Week 1 starts</dt><dd>{date(term.startDate)}</dd></div>}
        {term && <div><dt>Weeks</dt><dd>{term.weekCount}{term.breaks.length > 0 && `, with ${term.breaks.length === 1 ? 'a break' : `${term.breaks.length} breaks`}`}</dd></div>}
        {term?.name && <div><dt>Term</dt><dd>{term.name}</dd></div>}
        {term?.breaks.map((b, i) => <div key={i}><dt>{b.label || 'Break'}</dt><dd>From {date(b.startDate)}, {b.weeks === 1 ? '1 week' : `${b.weeks} weeks`}</dd></div>)}
      </dl>
      {work.length > 0 && (
        <section>
          <h3>Tests and assignments</h3>
          <ul>
            {work.map((w, i) => (
              <li key={i}>
                <span><strong>{w.title}</strong><small>{[w.kind && KINDS[w.kind], w.dueDate && `${date(w.dueDate)}${w.dueTime ? `, ${showTime(w.dueTime)}` : ''}`].filter(Boolean).join(' · ') || 'No date'}</small></span>
                {w.weight !== null && <span>{w.weight}%</span>}
              </li>
            ))}
          </ul>
          {total > 0 && <p className={styles.quiet}>Adds up to {Math.round(total * 100) / 100}% of the grade.</p>}
        </section>
      )}
      {classes.length > 0 && (
        <section>
          <h3>Class times</h3>
          <ul>
            {classes.map((c, i) => (
              <li key={i}><span><strong>{c.title || CLASSES[c.kind]}</strong><small>{[`${DAYS[c.weekday - 1]}, ${showTime(c.startTime)} to ${showTime(c.endTime)}`, c.location, c.weeks && `Weeks ${c.weeks.join(', ')}`].filter(Boolean).join(' · ')}</small></span></li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
