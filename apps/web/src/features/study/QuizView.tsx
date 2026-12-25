import type { Attempt, Database, Item, Quiz, QuizQuestion } from '@uninote/core';
import { localDate } from '@uninote/core';
import { answersOf, isAnswered, missedQuestions } from '@uninote/core/study';
import { Button, cx, EmptyState, IconAdd, IconButton, IconCheck, IconChecklist, IconDelete, IconEdit, IconHide, IconShow, useToast } from '@uninote/ui';
import { useState } from 'react';
import { useDates, useDb, useLive } from '../../data';
import { ItemWindow } from '../make/ItemWindow';
import list from '../make/make.module.css';
import { SourceLink } from '../make/SourceLink';
import { MarkdownView } from '../notes/MarkdownView';
import { lower } from '../plan/usePlan';
import { QuestionDialog } from './QuestionDialog';
import styles from './study.module.css';
import { useAttempts } from './useAttempts';
import { lastFinished, openAttempts, plural, scoreWords } from './useStudy';

/** Changes the questions from what they are at that moment, so an edit elsewhere is not undone. */
const change = (db: Database, quizId: string, edit: (all: QuizQuestion[]) => QuizQuestion[]) =>
  db.write(async (tx) => {
    const quiz = await tx.quizzes.get(quizId);
    if (quiz) await tx.quizzes.update(quizId, { questions: edit(quiz.questions) });
  });

/** One set of practice questions: sit it, read it through and change it. */
export default function QuizView({ item }: { item: Item }) {
  const db = useDb();
  const toast = useToast();
  const quizId = item.quizId ?? '';
  const found = useLive(async (db) => ({ quiz: await db.quizzes.get(quizId), attempts: await db.attempts.list({ where: { paperId: item.paperId } }) }), [quizId, item.paperId]);
  const [editing, setEditing] = useState<QuizQuestion | 'new' | null>(null);
  const [answers, setAnswers] = useState(false);
  if (!found?.quiz) return null;
  const { quiz, attempts } = found;
  const { questions } = quiz;
  const remove = async (q: QuizQuestion, at: number) => {
    await change(db, quizId, (all) => all.filter((x) => x.id !== q.id));
    toast({ text: 'Question deleted', undo: () => change(db, quizId, (all) => all.toSpliced(at, 0, q)) });
  };
  return (
    <ItemWindow item={item} count={plural(questions.length, 'question')}>
      {questions.length ? (
        <>
          <QuizTop quiz={quiz} attempts={attempts} />
          <div className={styles.sectionHead}>
            <h2>Questions</h2>
            <Button variant="quiet" size="sm" icon={answers ? IconHide : IconShow} aria-pressed={answers} onClick={() => setAnswers(!answers)}>{answers ? 'Hide answers' : 'Show answers'}</Button>
          </div>
          <ol className={list.cards}>
            {questions.map((q, i) => (
              <li key={q.id} className={list.card}>
                <div className={list.cardText}>
                  <MarkdownView body={q.prompt} className={list.front} />
                  {q.type === 'choice' ? (
                    <ul className={list.options}>
                      {q.options.map((o) => {
                        const right = answers && o === q.answer;
                        return (
                          <li key={o} className={cx(right && list.right)}>
                            {right ? <IconCheck aria-hidden /> : <span aria-hidden />}
                            <MarkdownView body={o} />
                            {right && <span className="u-hidden">Right answer</span>}
                          </li>
                        );
                      })}
                    </ul>
                  ) : answers && <MarkdownView body={q.answer} />}
                  {answers && q.explanation && <MarkdownView body={q.explanation} className={list.why} />}
                  <SourceLink source={q.source} />
                </div>
                <div className={list.cardEnd}>
                  <IconButton icon={IconEdit} label={`Edit question ${i + 1}`} onClick={() => setEditing(q)} />
                  <IconButton icon={IconDelete} label={`Delete question ${i + 1}`} onClick={() => void remove(q, i)} />
                </div>
              </li>
            ))}
          </ol>
        </>
      ) : <EmptyState icon={IconChecklist} title="No questions here">Add one, with the answer you would want to give.</EmptyState>}
      <div className={questions.length ? styles.buttons : styles.middleButtons}><Button icon={IconAdd} onClick={() => setEditing('new')}>Add a question</Button></div>
      {editing && (
        <QuestionDialog
          question={editing === 'new' ? null : editing} onClose={() => setEditing(null)}
          onSave={(q) => change(db, quizId, (all) => (all.some((x) => x.id === q.id) ? all.map((x) => (x.id === q.id ? q : x)) : [...all, q]))}
        />
      )}
    </ItemWindow>
  );
}

function QuizTop({ quiz, attempts }: { quiz: Quiz; attempts: Attempt[] }) {
  const { relative } = useDates();
  const { start, resume, restart } = useAttempts();
  const own = attempts.filter((a) => a.quizId === quiz.id);
  const open = openAttempts(own)[0];
  const last = lastFinished(own, quiz.id);
  const missed = missedQuestions([quiz], attempts);
  const all = { quizId: quiz.id, paperId: quiz.paperId, questionIds: quiz.questions.map((q) => q.id) };
  const done = open ? answersOf(open).filter(isAnswered).length : 0;
  return (
    <section className={styles.panel} aria-label="Practise these questions">
      <p className={styles.big}>{open ? `You are ${done} of ${open.answers.length} through` : last ? `Last time, ${scoreWords(last)}` : `${plural(quiz.questions.length, 'question')} to try`}</p>
      <p className={styles.quiet}>
        {open ? 'Your answers so far are kept.' : last ? `${capital(lower(relative(localDate(new Date(last.finishedAt!)))))}.${missed.length ? ` ${missed.length} not right yet.` : ''}` : 'You see after each one whether it was right, and why.'}
      </p>
      <div className={styles.buttons}>
        {open ? (
          <>
            <Button variant="primary" onClick={() => resume(open)}>Carry on</Button>
            <Button onClick={() => void restart(open, all)}>Start again</Button>
          </>
        ) : (
          <>
            {missed.length > 0 && missed.length < quiz.questions.length && <Button variant="primary" onClick={() => void start({ ...all, questionIds: missed.map((q) => q.id) })}>Practise the {missed.length === 1 ? 'one' : missed.length} you missed</Button>}
            <Button variant={missed.length > 0 && missed.length < quiz.questions.length ? 'secondary' : 'primary'} onClick={() => void start(all)}>{last ? 'Try them all again' : 'Start'}</Button>
          </>
        )}
      </div>
    </section>
  );
}
const capital = (s: string) => s[0]!.toUpperCase() + s.slice(1);
