import { sizeOf } from '@uninote/ai';
import type { Item } from '@uninote/core';
import { Button, Dialog, Progress, Select, TextField } from '@uninote/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { paths } from '../../app/paths';
import { keepStorage } from '../../app/storage';
import { useDb, useLibrary } from '../../data';
import { AiGate } from '../ask/AiGate';
import { useAi } from '../ask/useAi';
import { problemWords } from '../ask/words';
import { picturesOf, type PictureItem } from '../capture/photos';
import { ReadPhotos } from '../capture/ReadPhotos';
import { MarkdownView } from '../notes/MarkdownView';
import { clockText, startOfPage } from '../search/place';
import { onText } from '../search/text/store';
import { inputOf, type Kind, KINDS, kindOf, lastThatFits, type Made, make, passagesOf, readSources, saveMade, type Source, withExample } from './make';
import styles from './make.module.css';

const STATES: Partial<Record<string, string>> = {
  waiting: 'is still being read. This goes on by itself once it is ready.', missing: 'is not on this device yet. Open it once to bring it here.',
  empty: 'has no words that can be read, such as a scanned page.', unsupported: 'is a type that has no words to read.', failed: 'could not be read.',
};

/** Choose what to make, see it, then keep it or not. */
export function MakeDialog({ paperId, items, first, like, onClose }: {
  paperId: string;
  items: Item[];
  /** What is picked when it opens. */
  first?: Kind;
  /** A past paper whose style questions should follow, picked when it opens. */
  like?: string;
  onClose: () => void;
}) {
  const db = useDb();
  const [sources, setSources] = useState<Source[]>();
  const [pictures, setPictures] = useState<PictureItem | null>();
  const ids = items.map((i) => i.id).join();
  const list = useRef(items);
  useEffect(() => {
    let stopped = false;
    const look = () => void readSources(db, list.current).then((s) => !stopped && setSources(s));
    look();
    void (list.current.length === 1 ? picturesOf(db, list.current[0]!) : Promise.resolve(null)).then((p) => !stopped && setPictures(p));
    const off = onText((fileId) => list.current.some((i) => (i.recordingId ?? i.fileId) === fileId) && look());
    return () => {
      stopped = true;
      off();
    };
  }, [db, ids]);
  if (!sources || pictures === undefined) return null;
  // A photo has no words of its own until they are typed out, so that is the one thing to offer.
  if (pictures && !sources[0]!.text.pages.some((p) => p.trim())) return <ReadPhotos from={pictures} onClose={onClose} />;
  return <Choose paperId={paperId} sources={sources} pictures={pictures} first={first} like={like} onClose={onClose} />;
}

function Choose({ paperId, sources, pictures, first = 'summary', like = '', onClose }: { paperId: string; sources: Source[]; pictures: PictureItem | null; first: Kind | undefined; like: string | undefined; onClose: () => void }) {
  const db = useDb();
  const { ai, engine } = useAi();
  const { papers } = useLibrary();
  const navigate = useNavigate();
  const [kind, setKind] = useState<Kind>(first);
  const [counts, setCounts] = useState<Partial<Record<Kind, number>>>({ cards: 12, quiz: 8 });
  const [focus, setFocus] = useState('');
  const [likeId, setLike] = useState(like);
  const past = usePastPapers(paperId, sources);
  const example = kind === 'quiz' ? past.find((p) => p.item.id === likeId) : undefined;
  const [making, setMaking] = useState<AbortController | null>(null);
  const [made, setMade] = useState<Made | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [saving, setSaving] = useState(false);
  const [photos, setPhotos] = useState(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => void (live.current = false);
  }, []);

  const one = sources.length === 1 ? sources[0]! : null;
  const readable = sources.filter((s) => s.text.state === 'done');
  // An example takes some of the room that the document would have had.
  const room = Math.floor(ai.maxInput / 4);
  const max = ai.maxInput - 1000 - (example ? room : 0);
  const whole = useMemo(() => sizeOf(inputOf(passagesOf(readable), '')) <= max, [readable, max]);
  const pages = one?.text.pages.length ?? 0;
  const unit = one?.text.unit ?? 'page';
  const [chosenRange, setRange] = useState<{ from: number; to: number } | null>(null);
  const range = useMemo(() => (one && !whole ? (chosenRange ?? { from: 1, to: lastThatFits(one, 1, max) }) : undefined), [one, whole, chosenRange, max]);
  const passages = useMemo(() => passagesOf(readable, range), [readable, range]);
  const input = inputOf(passages, focus, kindOf(kind).counts ? counts[kind] : undefined);
  const sent = example ? withExample(input, example, room) : input;
  const tooLong = sizeOf(sent) > ai.maxInput;
  const { label, counts: amounts } = kindOf(kind);
  const title = one ? `${label}: ${one.item.title}` : `${label}: ${papers.find((p) => p.id === paperId)?.name ?? ''}`;

  const start = async () => {
    if (!passages.length || tooLong) return;
    const stop = new AbortController();
    setProblem(null);
    setMaking(stop);
    try {
      const result = await make(ai, kind, sent, stop.signal, passages.length);
      if (live.current && !stop.signal.aborted) setMade(result);
    } catch (error) {
      if (live.current) setProblem(stop.signal.aborted ? null : problemWords(error));
    } finally {
      if (live.current) setMaking(null);
    }
  };
  const close = () => {
    // Making it used some of the day's share, so one stray press should not throw it away.
    if (made && !leaving) return setLeaving(true);
    making?.abort();
    onClose();
  };
  const save = async () => {
    if (!made || saving) return;
    setSaving(true);
    try {
      const weeks = new Set(sources.map((s) => s.item.week));
      const id = await saveMade(db, made, { paperId, week: weeks.size === 1 ? sources[0]!.item.week : null, title: title.slice(0, 200), engine, sources });
      void keepStorage();
      onClose();
      void navigate(paths.item({ id }));
    } catch (error) {
      console.warn(error);
      setSaving(false);
      setProblem('It could not be saved. The device may be full. Free some space and try again.');
    }
  };
  if (photos && pictures) return <ReadPhotos from={pictures} onClose={onClose} />;

  const footer = leaving ? (
    <><Button onClick={onClose}>Throw it away</Button><Button variant="primary" onClick={() => setLeaving(false)}>Keep looking</Button></>
  ) : made ? (
    <><Button onClick={() => setMade(null)}>Change</Button><Button variant="primary" disabled={saving} onClick={() => void save()}>Save</Button></>
  ) : making ? <Button onClick={() => making.abort()}>Stop</Button> : undefined;

  return (
    <Dialog open wide onClose={close} title={made ? label : one ? `Make from ${one.item.title}` : `Make from ${sources.length} items`} {...(footer ? { footer } : {})}>
      <AiGate onLeave={onClose}>
        <div role="alert">{problem && <p className={styles.problem}>{problem}</p>}{leaving && <p className={styles.problem}>This has not been saved.</p>}</div>
        {made ? <Preview made={made} /> : making ? <Progress label={`Making ${label.toLowerCase()}. This can take a minute`} /> : (
          <form
            className={styles.form}
            onSubmit={(e) => {
              e.preventDefault();
              void start();
            }}
          >
            {sources.filter((s) => s.text.state !== 'done').map((s) => <p key={s.item.id} className={styles.note}><strong>{s.item.title}</strong> {s.item.recordingId ? 'has no transcript yet. Open it to make one.' : (STATES[s.text.state] ?? STATES.failed)}</p>)}
            <fieldset className={styles.kinds}>
              <legend>What to make</legend>
              {KINDS.map((k) => (
                <label key={k.value} className={styles.kind}>
                  <input type="radio" name="kind" value={k.value} aria-label={k.label} checked={kind === k.value} onChange={() => setKind(k.value)} />
                  <span><span className={styles.kindName}>{k.label}</span><span className={styles.hint}>{k.hint}</span></span>
                </label>
              ))}
            </fieldset>
            {(amounts || range) && (
              <div className={styles.pair}>
                {amounts && <Select label="How many" value={String(counts[kind])} onChange={(n) => setCounts({ ...counts, [kind]: Number(n) })} options={amounts.map((n) => ({ value: String(n), label: `About ${n}` }))} />}
                {range && one && (
                  <>
                    <Select label={unit === 'time' ? 'From' : `From ${unit}`} value={String(range.from)} options={places(unit, 1, pages)} onChange={(n) => setRange({ from: Number(n), to: lastThatFits(one, Number(n), max) })} />
                    <Select label={unit === 'time' ? 'To' : `To ${unit}`} value={String(range.to)} options={places(unit, range.from, pages, true)} onChange={(n) => setRange({ ...range, to: Number(n) })} />
                  </>
                )}
              </div>
            )}
            {kind === 'quiz' && past.length > 0 && (
              <Select
                label="In the style of" value={example ? likeId : ''} onChange={setLike} hint="The questions are still about your own material. The past paper is only an example of how they are asked."
                options={[{ value: '', label: 'Nothing in particular' }, ...past.map((p) => ({ value: p.item.id, label: p.item.title }))]}
              />
            )}
            {range && !tooLong && <p className={styles.hint}>This is longer than the AI can read at once, so it takes a part at a time.</p>}
            <TextField label="Anything to focus on?" hint="Optional" value={focus} maxLength={example ? 320 : 400} autoComplete="off" onChange={(e) => setFocus(e.target.value)} />
            <div role="status">{tooLong && <p className={styles.note}>{one ? 'That is more than the AI can read at once. Choose less of it.' : 'Together these are more than the AI can read at once. Choose fewer, or do them one at a time.'}</p>}</div>
            <div className={styles.go}>
              {pictures && <Button onClick={() => setPhotos(true)}>Type out its pictures</Button>}
              <Button type="submit" variant="primary" disabled={!passages.length || tooLong}>Make {label.toLowerCase()}</Button>
            </div>
          </form>
        )}
      </AiGate>
    </Dialog>
  );
}

/** Past papers in the same paper that can be read, apart from what the questions are about. */
function usePastPapers(paperId: string, sources: readonly Source[]): Source[] {
  const db = useDb();
  const [past, setPast] = useState<Source[]>([]);
  const own = sources.map((s) => s.item.id).join();
  useEffect(() => {
    let stopped = false;
    void db.items.list({ where: { paperId } })
      .then((items) => readSources(db, items.filter((i) => i.kind === 'past-paper' && !own.split(',').includes(i.id))))
      .then((all) => !stopped && setPast(all.filter((s) => s.text.state === 'done')));
    return () => void (stopped = true);
  }, [db, paperId, own]);
  return past;
}

/** Page numbers, or for a recording the times where each part begins or, as the last one, ends. */
const places = (unit: string, from: number, to: number, end = false) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => ({
  value: String(from + i), label: unit === 'time' ? clockText(startOfPage(from + i + Number(end))) : String(from + i),
}));

function Preview({ made }: { made: Made }) {
  return (
    <div className={styles.preview}>
      <p className={styles.hint}>Written by AI, which makes mistakes. You can change any of it once it is saved.</p>
      {'body' in made ? <MarkdownView body={made.body} label="What was made" /> : 'cards' in made ? (
        <ol className={styles.cards}>
          {made.cards.map((c, i) => <li key={i} className={styles.card}><MarkdownView body={c.front} className={styles.front} /><MarkdownView body={c.back} /></li>)}
        </ol>
      ) : (
        <ol className={styles.cards}>
          {made.questions.map((q, i) => (
            <li key={i} className={styles.card}>
              <MarkdownView body={q.prompt} className={styles.front} />
              <MarkdownView body={q.answer} />
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
