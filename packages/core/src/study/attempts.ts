import type { Database } from '../db';
import type { Attempt, AttemptAnswer, Millis, Quiz, QuizQuestion } from '../schema';

/** Sitting a quiz. An attempt lists its questions from the start, so it can be left and picked up again anywhere. */

export const isAnswered = (a: AttemptAnswer): boolean => a.correct !== null || a.response !== '';
export const isRight = (question: Pick<QuizQuestion, 'answer'>, response: string): boolean => response === question.answer;

export function startAttempt(db: Database, input: { quizId?: string; paperId: string; taskId?: string | null; minutes?: number | null; questionIds: readonly string[] }, now: Millis): Promise<Attempt> {
  const { quizId = '', paperId, taskId = null, minutes = null, questionIds } = input;
  return db.attempts.create({ quizId, paperId, taskId, minutes, startedAt: now, answers: questionIds.map((questionId) => ({ questionId, response: '', correct: null })) });
}

/** Changes one answer and leaves the rest as they are in the database. Does nothing once it is handed in, except marking. */
export const saveAnswer = (db: Database, attemptId: string, questionId: string, change: Partial<Pick<AttemptAnswer, 'response' | 'correct'>>) =>
  db.attempts.update(attemptId, ({ answers }) => ({ answers: answers.map((a) => (a.questionId === questionId ? { ...a, ...change } : a)) }));

/** When a timed attempt is over. The clock keeps going while the app is closed, as it would in the real thing. */
export const endsAt = ({ startedAt, minutes }: Pick<Attempt, 'startedAt' | 'minutes'>): Millis | null => (minutes ? startedAt + minutes * 60_000 : null);

/** Ends an attempt. Choices are marked here, short answers by the student. What was not answered stays unmarked. */
export function handIn(db: Database, attemptId: string, questions: ReadonlyMap<string, QuizQuestion>, now: Millis): Promise<Attempt> {
  return db.attempts.update(attemptId, (attempt) => {
    if (attempt.finishedAt) return {};
    const answers = attempt.answers.map((a) => {
      const question = questions.get(a.questionId);
      return a.correct === null && a.response && question?.type === 'choice' ? { ...a, correct: isRight(question, a.response) } : a;
    });
    return { answers, finishedAt: Math.min(now, endsAt(attempt) ?? now) };
  });
}

export interface Score {
  asked: number;
  right: number;
  wrong: number;
  /** Answered, and waiting for the student to mark it. */
  unmarked: number;
  blank: number;
}
export function scoreOf({ answers }: Pick<Attempt, 'answers'>): Score {
  const count = (test: (a: AttemptAnswer) => boolean) => answers.filter(test).length;
  return {
    asked: answers.length, right: count((a) => a.correct === true), wrong: count((a) => a.correct === false),
    unmarked: count((a) => a.correct === null && a.response !== ''), blank: count((a) => !isAnswered(a)),
  };
}

/** The last mark each question got. Answers that were never marked are left out. */
export function lastMarks(attempts: readonly Attempt[]): Map<string, boolean> {
  const marks = new Map<string, boolean>();
  for (const { answers } of [...attempts].sort((a, b) => a.startedAt - b.startedAt || (a.id < b.id ? -1 : 1))) {
    for (const a of answers) if (a.correct !== null) marks.set(a.questionId, a.correct);
  }
  return marks;
}

/** Questions whose last answer was not right. */
export function missedQuestions(quizzes: readonly Quiz[], attempts: readonly Attempt[]): QuizQuestion[] {
  const marks = lastMarks(attempts);
  return quizzes.flatMap((q) => q.questions).filter((q) => marks.get(q.id) === false);
}

/** A number from words, the same on every device. */
function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return (h ^ (h >>> 13)) >>> 0;
}
/** Mixed up, but the same way each time for the same `seed`. */
export const shuffled = <T>(list: readonly T[], seed: string, keyOf: (item: T) => string): T[] =>
  list.map((item) => ({ item, at: hash(`${seed}|${keyOf(item)}`) })).sort((a, b) => a.at - b.at).map((x) => x.item);

/** Options that only make sense in their place, such as "All of the above". */
const FIXED = /\b(above|below|all of|none of|neither|both|either|[a-f] (and|or) [a-f])\b/i;
/** The options in the order for this attempt, so that nobody learns "the second one". */
export const optionsFor = (question: Pick<QuizQuestion, 'id' | 'options'>, attemptId: string): string[] =>
  question.options.some((o) => FIXED.test(o)) ? [...question.options] : shuffled(question.options, `${attemptId}|${question.id}`, (o) => o);
