import { type AiInput, type Marked, markSchema } from '@uninote/ai';
import type { QuizQuestion } from '@uninote/core';
import { Button, Dialog, Progress } from '@uninote/ui';
import { useEffect, useState } from 'react';
import { AiGate } from '../ask/AiGate';
import { cleanMarkdown } from '../ask/clean';
import { useAi } from '../ask/useAi';
import { problemWords } from '../ask/words';
import { MarkdownView } from '../notes/MarkdownView';
import styles from './study.module.css';

const VERDICTS: Record<Marked['verdict'], string> = { right: 'The AI thinks you had it', partly: 'The AI thinks you had part of it', wrong: 'The AI thinks you did not have it' };

/** A second opinion on a short answer. The student still gives the mark. */
export function CompareWithAi({ question, response, onClose }: { question: QuizQuestion; response: string; onClose: () => void }) {
  return (
    <Dialog open onClose={onClose} title="Compare with AI" footer={<Button onClick={onClose}>Close</Button>}>
      <AiGate onLeave={onClose}><Opinion question={question} response={response} /></AiGate>
    </Dialog>
  );
}

const part = (title: string, text: string) => ({ itemId: '', page: null, title, text });
export const markInput = (question: QuizQuestion, response: string): AiInput => ({
  request: '', passages: [part('The question', question.prompt), part('The answer it should match', question.answer), part('What the student wrote', response)],
});

function Opinion({ question, response }: { question: QuizQuestion; response: string }) {
  const { ai } = useAi();
  const [turn, setTurn] = useState(0);
  const [result, setResult] = useState<{ marked?: Marked; problem?: string | null }>({});
  useEffect(() => {
    const stop = new AbortController();
    setResult({});
    // A moment later, so that opening and closing at once sends nothing.
    const timer = setTimeout(() => {
      ai.run({ task: 'mark', input: markInput(question, response), schema: markSchema, signal: stop.signal })
        .then((marked) => !stop.signal.aborted && setResult({ marked: { ...marked, why: cleanMarkdown(marked.why).body } }))
        .catch((error: unknown) => !stop.signal.aborted && setResult({ problem: problemWords(error) }));
    }, 50);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [ai, question, response, turn]);
  const { marked, problem } = result;
  if (problem) return <div className={styles.form}><p role="alert">{problem}</p><div><Button onClick={() => setTurn(turn + 1)}>Try again</Button></div></div>;
  if (!marked) return <Progress label="Comparing" />;
  return (
    <div className={styles.form} role="status">
      <h3>{VERDICTS[marked.verdict]}</h3>
      {marked.why && <MarkdownView body={marked.why} />}
      <p className={styles.quiet}>AI makes mistakes, so the mark is still yours to give.</p>
    </div>
  );
}
