import type { Attempt, Database } from '@uninote/core';
import { answersOf, isAnswered, startAttempt } from '@uninote/core/study';
import { useToast } from '@uninote/ui';
import { useNavigate } from 'react-router';
import { paths } from '../../app/paths';
import { useDb } from '../../data';

export type Sitting = Parameters<typeof startAttempt>[1];

/** Ends one that was begun. What was answered still counts, and one with no answers just goes. */
export const putAside = (db: Database, attempt: Attempt) =>
  answersOf(attempt).some(isAnswered) ? db.attempts.update(attempt.id, { finishedAt: Date.now() }) : db.attempts.remove(attempt.id);

/** Starting and picking up practice questions, from any screen. */
export function useAttempts() {
  const db = useDb();
  const navigate = useNavigate();
  const toast = useToast();
  const start = async (sitting: Sitting, replace = false) => {
    try {
      const { id } = await startAttempt(db, sitting, Date.now());
      void navigate(paths.attempt(id), { replace });
    } catch (error) {
      console.error(error);
      toast({ text: 'That could not be started. The device may be full. Free some space and try again.' });
    }
  };
  return {
    start,
    resume: (attempt: Attempt) => void navigate(paths.attempt(attempt.id)),
    restart: async (attempt: Attempt, sitting: Sitting) => {
      await putAside(db, attempt);
      await start(sitting);
    },
  };
}
