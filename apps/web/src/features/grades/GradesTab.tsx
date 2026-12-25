import type { Assessment, Task } from '@uninote/core';
import { Button, EmptyState, Field, IconAdd, IconButton, IconEdit, IconTask, ListRow } from '@uninote/ui';
import { useState } from 'react';
import { useDb, useLibrary, useLive, useWords } from '../../data';
import { usePaper } from '../papers/usePaper';
import { byDue, kindLabel } from '../plan/tasks';
import { AssessmentDialog } from './AssessmentDialog';
import styles from './grades.module.css';
import { ScaleDialog } from './ScaleDialog';
import { letterFor, needed, showMark, showNeed, type Standing, standing } from './sums';

type Open = { kind: 'work'; work?: Assessment; from?: Task } | { kind: 'scale' } | null;

export default function GradesTab() {
  const paper = usePaper();
  const { one } = useWords();
  const { settings: { gradeScale: scale } } = useLibrary();
  const data = useLive(async (db) => {
    const [assessments, tasks] = await Promise.all([db.assessments.list({ where: { paperId: paper.id } }), db.tasks.list({ where: { paperId: paper.id } })]);
    return { assessments, tasks };
  }, [paper.id]);
  const [open, setOpen] = useState<Open>(null);
  /** Marks the student is only trying out. Never saved. */
  const [guesses, setGuesses] = useState<ReadonlyMap<string, number>>(new Map());
  if (!data) return null;

  const dueOf = (a: Assessment) => data.tasks.find((t) => t.id === a.taskId);
  const works = [...data.assessments].sort((a, b) => {
    const [x, y] = [dueOf(a), dueOf(b)];
    return (x && y && byDue(x, y)) || a.createdAt - b.createdAt || a.position - b.position || (a.id < b.id ? -1 : 1);
  });
  const loose = data.tasks.filter((t) => t.kind !== 'todo' && !t.repeat && !t.seriesId && !works.some((a) => a.taskId === t.id)).sort(byDue);
  const now = standing(works);
  const guessed = works.some((a) => a.score === null && guesses.has(a.id));
  const shown = guessed ? standing(works, guesses) : now;
  const letter = (mark: number) => letterFor(mark, scale);

  return (
    <>
      {works.length ? (
        <>
          <dl className={styles.top}>
            <div><dt>Average so far</dt><dd>{now.average === null ? 'None yet' : <>{showMark(now.average)} <small>{letter(now.average)}</small></>}</dd></div>
            <div><dt>Marked</dt><dd>{showMark(now.marked)} <small>of the grade</small></dd></div>
            <div>
              <dt>{guessed ? 'Can finish on, with your guesses' : 'Can still finish on'}</dt>
              <dd>{shown.lowest === null ? 'Check weights' : shown.open < 1e-9 ? <>{showMark(shown.lowest)} <small>{letter(shown.lowest)}</small></> : `${showMark(shown.lowest)} to ${showMark(shown.highest!)}`}</dd>
            </div>
          </dl>
          <Need key={paper.id} now={shown} left={works.filter((a) => a.score === null && a.weight > 0 && !guesses.has(a.id))} guessed={guessed} />
          <Weights now={now} one={one} />
          <table className={styles.work}>
            <caption className="u-hidden">What counts towards {paper.name}</caption>
            <thead><tr><th scope="col">Work</th><th scope="col">Weight</th><th scope="col">Mark</th><th scope="col"><span className="u-hidden">Edit</span></th></tr></thead>
            <tbody>
              {works.map((a) => (
                <tr key={a.id}>
                  <td><button type="button" className={styles.title} onClick={() => setOpen({ kind: 'work', work: a })}>{a.title}</button></td>
                  <td>{a.weight > 0 ? `${a.weight}%` : <span className={styles.quiet}>None</span>}</td>
                  <td>
                    {a.score !== null ? (
                      <>{a.outOf > 0 ? showMark((a.score / a.outOf) * 100) : ''} <span className={`${styles.quiet} ${styles.small}`}>{a.score}/{a.outOf}</span></>
                    ) : (
                      <span className={styles.guess}>
                        <input
                          className="u-input" inputMode="decimal" aria-label={`Try a mark for ${a.title}, in percent`} placeholder="Try %" autoComplete="off" maxLength={5}
                          onChange={(e) => {
                            const value = Number(e.target.value.replace(',', '.').replace('%', ''));
                            const next = new Map(guesses);
                            if (e.target.value.trim() && value >= 0 && value <= 100) next.set(a.id, value);
                            else next.delete(a.id);
                            setGuesses(next);
                          }}
                        />
                      </span>
                    )}
                  </td>
                  <td><IconButton icon={IconEdit} label={`Edit ${a.title}`} onClick={() => setOpen({ kind: 'work', work: a })} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : (
        <EmptyState icon={IconTask} title="What counts towards your grade?" action={<Button onClick={() => setOpen({ kind: 'work' })}>Add an assessment</Button>}>
          Add each test, assignment and exam with its weight. Then you can see what you need on the rest.
        </EmptyState>
      )}
      {works.length > 0 && (
        <div className={styles.tools}>
          <Button icon={IconAdd} onClick={() => setOpen({ kind: 'work' })}>Add an assessment</Button>
          <Button variant="quiet" onClick={() => setOpen({ kind: 'scale' })}>{scale.length ? 'Edit letter grades' : 'Use letter grades'}</Button>
        </div>
      )}
      {loose.length > 0 && (
        <section className={styles.section}>
          <h2>In your plan, with no weight</h2>
          <ul>
            {loose.map((t) => <li key={t.id}><ListRow title={t.title} detail={kindLabel(t.kind)} trail={<Button size="sm" aria-label={`Add a weight for ${t.title}`} onClick={() => setOpen({ kind: 'work', from: t })}>Add weight</Button>} /></li>)}
          </ul>
        </section>
      )}
      {open?.kind === 'work' && <AssessmentDialog paperId={paper.id} {...(open.work ? { work: open.work } : {})} {...(open.from ? { from: open.from } : {})} onClose={() => setOpen(null)} />}
      {open?.kind === 'scale' && <ScaleDialog onClose={() => setOpen(null)} />}
    </>
  );
}

function Weights({ now, one }: { now: Standing; one: string }) {
  const show = (n: number) => `${Number(n.toFixed(2))}%`;
  if (now.highest === null) {
    return <p role="status" className={styles.small} style={{ marginBottom: 16 }}><strong>The weights add up to {show(now.listed)}.</strong> Check them against your {one} outline. Until they are 100% or less, a final mark cannot be worked out.</p>;
  }
  if (now.unlisted > 0) {
    return <p role="status" className={styles.small} style={{ marginBottom: 16 }}><strong>The weights add up to {show(now.listed)}.</strong> The other {show(now.unlisted)} is not listed, so it is counted as still to come.</p>;
  }
  return null;
}

function Need({ now, left, guessed }: { now: Standing; left: Assessment[]; guessed: boolean }) {
  const db = useDb();
  const paper = usePaper();
  const { settings: { gradeScale: scale } } = useLibrary();
  const target = paper.targetGrade;
  const [text, setText] = useState(target === null ? '' : String(target));
  const save = (value: string) => {
    setText(value);
    const mark = Number(value.replace(',', '.').replace('%', ''));
    const targetGrade = value.trim() && mark > 0 && mark <= 100 ? mark : null;
    if (targetGrade !== target) void db.papers.update(paper.id, { targetGrade });
  };
  const wrong = text.trim() !== '' && !(Number(text.replace(',', '.').replace('%', '')) > 0 && Number(text.replace(',', '.').replace('%', '')) <= 100);
  const result = target === null ? null : needed(target, now);
  const names = left.length === 1 && now.unlisted === 0 ? left[0]!.title : null;
  const goal = target === null ? '' : `${showMark(target)}${letterFor(target, scale) ? ` (${letterFor(target, scale)})` : ''}`;
  const withGuesses = guessed ? ' With your guesses.' : '';
  return (
    <section className={styles.need} aria-label="What you need">
      <Field label="Aiming for (%)" error={wrong ? 'Use 1 to 100.' : null}>
        {(props) => <input className="u-input" inputMode="decimal" autoComplete="off" maxLength={5} placeholder="65" value={text} onChange={(e) => save(e.target.value)} list="grade-marks" {...props} />}
      </Field>
      <datalist id="grade-marks">{scale.filter((b) => b.min > 0).map((b) => <option key={b.letter} value={b.min}>{b.letter}</option>)}</datalist>
      <div role="status">
        {!result ? <p className={styles.quiet}>Say what final mark you want, and this shows what it takes.</p>
        : result.state === 'possible' ? (
          <>
            <p><strong>{names ? `You need ${showNeed(result.average)} on ${names}` : `You need ${showNeed(result.average)} on average from here`}</strong></p>
            <p className={`${styles.quiet} ${styles.small}`}>
              To finish on {goal}{names ? '.' : `, across the ${showNeed(now.open)} still to come${left.length > 1 && !now.unlisted ? `: ${left.map((a) => a.title).join(', ')}` : ''}.`}{withGuesses}
            </p>
          </>
        )
        : result.state === 'reached' ? <p><strong>You have reached {goal}</strong><br /><span className={styles.small}>Even with nothing more.{withGuesses}</span></p>
        : result.state === 'out-of-reach' ? <p><strong>{goal} is out of reach</strong><br /><span className={styles.small}>Full marks on everything left would give {showMark(result.best)}.{withGuesses}</span></p>
        : result.state === 'missed' ? <p><strong>You finished on {showMark(result.final)}</strong><br /><span className={styles.small}>Everything has a mark, and {goal} was not reached.{withGuesses}</span></p>
        : <p><strong>Check the weights first</strong><br /><span className={styles.small}>They add up to more than 100%.</span></p>}
        {result && result.state === 'possible' && <p className={`${styles.quiet} ${styles.small}`}>Some exams also have a pass mark of their own.</p>}
      </div>
    </section>
  );
}
