import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import type { AskContext } from '../../app/feature';
import { paths } from '../../app/paths';
import { useDb } from '../../data';
import { addQuestion } from './store';

/** Takes a question from the Ask bar to a page of its own. */
export default function TakeQuestion({ question, context, onClose }: { question: string; context: AskContext; onClose: () => void }) {
  const db = useDb();
  const navigate = useNavigate();
  const taken = useRef(false);
  useEffect(() => {
    // Once, even though React runs effects twice in development.
    if (taken.current) return;
    taken.current = true;
    void addQuestion(db, { question, paperId: context.paperId, itemId: null }).then((id) => {
      onClose();
      void navigate(paths.ask(id));
    });
  }, [db, navigate, question, context, onClose]);
  return null;
}
