import { Button, EmptyState, IconAsk, IconNote, Progress } from '@uninote/ui';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { NotFound } from '../../app/ErrorPage';
import { Page } from '../../app/Page';
import { paths } from '../../app/paths';
import { useDb, useFiles, useLibrary, useLive, useWords } from '../../data';
import { MarkdownView } from '../notes/MarkdownView';
import { newNote } from '../notes/save';
import { PickPaper } from '../papers/PickPaper';
import { AiGate } from './AiGate';
import { AskForm } from './AskForm';
import styles from './ask.module.css';
import { cleanMarkdown, plainLine, sourceList } from './clean';
import { addQuestion, answerQuestion, type Asked, isWorking, stopAsking } from './store';
import { useAi } from './useAi';
import { useAsked } from './useAsked';

export default function AnswerPage() {
  const { askId } = useParams();
  const list = useAsked();
  const asked = list?.find((a) => a.id === askId);
  if (!list) return null;
  return asked ? <OneAnswer key={asked.id} asked={asked} /> : <NotFound />;
}

const placeWords = (page: number | null, unit: string) => (page ? `${unit} ${page}` : '');

/** The places an answer points to, each once, numbered in the order they come up. */
function useCited({ answer, sources = [] }: Asked) {
  return useMemo(() => {
    const cited: { passage: number; itemId: string; page: number | null; label: string; quotes: string[] }[] = [];
    const parts = (answer?.parts ?? []).map((part) => ({
      body: cleanMarkdown(part.text).body,
      refs: [...new Set(part.citations.map((c) => {
        let at = cited.findIndex((x) => x.passage === c.passage);
        if (at < 0) {
          const s = sources[c.passage];
          at = cited.push({ passage: c.passage, itemId: c.itemId, page: c.page, label: [s?.title, placeWords(c.page, s?.unit ?? 'page')].filter(Boolean).join(', '), quotes: [] }) - 1;
        }
        if (!cited[at]!.quotes.includes(c.quote)) cited[at]!.quotes.push(c.quote);
        return at;
      }))],
    }));
    return { parts, cited, unsupported: (answer?.unsupported ?? []).map((t) => cleanMarkdown(t).body) };
  }, [answer, sources]);
}

function OneAnswer({ asked }: { asked: Asked }) {
  const db = useDb();
  const { papers } = useLibrary();
  const { many } = useWords();
  const navigate = useNavigate();
  const item = useLive(async (db) => (asked.itemId && (await db.items.get(asked.itemId))) || null, [asked.itemId]);
  const paper = papers.find((p) => p.id === asked.paperId);
  const { parts, cited, unsupported } = useCited(asked);
  const [picking, setPicking] = useState(false);
  const busy = asked.state === 'asking' && isWorking(asked.id);
  const done = asked.state === 'done';

  const askElsewhere = async () => navigate(paths.ask(await addQuestion(db, { question: asked.question, paperId: null, itemId: null })));
  const save = async (paperId: string) => {
    const refs = (list: number[]) => list.map((i) => `[\\[${i + 1}\\]](${`uninote:items/${cited[i]!.itemId}${cited[i]!.page ? `?page=${cited[i]!.page}` : ''}`})`).join(' ');
    const body = [
      '*Answered by AI from your documents. Check it against the sources.*',
      ...parts.map((p) => `${p.body}\n\n${refs(p.refs)}`),
      ...(unsupported.length ? ['## Without a source', ...unsupported] : []),
      '## Sources', sourceList(cited),
    ].join('\n\n');
    void navigate(paths.item({ id: await newNote(db, { paperId, week: null, title: plainLine(asked.question).length > 120 ? `${asked.question.slice(0, 117)}…` : asked.question, body }) }));
  };

  return (
    <Page
      narrow title={asked.question}
      detail={<>Looked in {item ? <Link to={paths.item(item)}>{item.title}</Link> : paper ? <Link to={paths.paper(paper.id)}>{paper.name}</Link> : `all ${many}`} · <Link to={paths.ask()}>All questions</Link></>}
    >
      {!done && (
        <AiGate>
          <Working asked={asked} busy={busy} />
        </AiGate>
      )}
      {done && !parts.length && (
        <EmptyState
          icon={IconAsk} title={asked.nothing ? 'Nothing here matches that' : unsupported.length ? 'No source could be found' : 'Your documents do not cover this'}
          action={(asked.paperId || asked.itemId) && <Button onClick={() => void askElsewhere()}>Look in all {many}</Button>}
        >
          {asked.nothing
            ? 'None of the documents here have those words, so the AI was not asked. Files you have just added may still be being read.'
            : unsupported.length ? 'The AI gave an answer, but its sources are not in your documents.' : 'The pages closest to your question do not answer it. Try other words, or add the document that does.'}
        </EmptyState>
      )}
      {done && parts.length > 0 && (
        <article aria-label="Answer" className={styles.answer}>
          {parts.map((p, i) => (
            <div key={i} className={styles.part}>
              <MarkdownView body={p.body} />
              <p className={styles.refs}>
                {p.refs.map((r) => (
                  <Link key={r} to={paths.item({ id: cited[r]!.itemId }, cited[r]!.page ?? undefined, cited[r]!.quotes[0])} aria-label={`Source ${r + 1}: ${cited[r]!.label}`} className={styles.ref}>{r + 1}</Link>
                ))}
              </p>
            </div>
          ))}
        </article>
      )}
      {done && unsupported.length > 0 && (
        <section className={styles.unsure} aria-labelledby="unsure">
          <h2 id="unsure">No source found for this</h2>
          <p>The AI also said this, but it could not be found in your documents. It may be wrong.</p>
          {unsupported.map((t, i) => <MarkdownView key={i} body={t} />)}
        </section>
      )}
      {done && cited.length > 0 && (
        <section className={styles.sources} aria-labelledby="sources">
          <h2 id="sources">Sources</h2>
          <ol>
            {cited.map((c) => (
              <li key={c.passage}>
                <Link to={paths.item({ id: c.itemId }, c.page ?? undefined, c.quotes[0])}>{c.label}</Link>
                {c.quotes.map((q) => <q key={q}>{q}</q>)}
              </li>
            ))}
          </ol>
          <div className={styles.buttons}>
            <Button icon={IconNote} onClick={() => (paper ? void save(paper.id) : setPicking(true))}>Save as note</Button>
          </div>
          <p className={styles.quiet}>Written by AI from the pages above. Check anything that matters.</p>
        </section>
      )}
      <div className={styles.next}><AskForm label="Ask something else" paperId={asked.paperId} /></div>
      {picking && <PickPaper title="Save to" onClose={() => setPicking(false)} onPick={(p) => void save(p.id)} />}
    </Page>
  );
}

/** Only shown once AI can be used, so a new question is asked as soon as this appears. */
function Working({ asked, busy }: { asked: Asked; busy: boolean }) {
  const db = useDb();
  const files = useFiles();
  const { ai } = useAi();
  const fresh = asked.state === 'new';
  useEffect(() => {
    if (fresh) void answerQuestion(db, files, ai, asked);
  }, [fresh, db, files, ai, asked]);
  if (fresh || busy) {
    return (
      <div className={styles.working}>
        <Progress label="Reading your documents" />
        <Button size="sm" onClick={() => stopAsking(asked.id)}>Stop</Button>
      </div>
    );
  }
  return (
    <div className={styles.notice} role="status">
      <p>{asked.problem ?? 'This was cut short before it was answered.'}</p>
      <div className={styles.buttons}><Button onClick={() => void answerQuestion(db, files, ai, asked)}>Ask again</Button></div>
    </div>
  );
}
