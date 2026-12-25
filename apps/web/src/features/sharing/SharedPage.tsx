import { isShareCode, type Shared } from '@uninote/core/share';
import { Button, Dialog, EmptyState, IconAlert, IconBack, IconButton, IconLink, IconOffline, ListRow, PaperDot, Progress, TextField, useToast } from '@uninote/ui';
import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import owner from '../../../../site/owner.json';
import { paths } from '../../app/paths';
import { keepStorage } from '../../app/storage';
import { useDates, useDb, useLibrary, useWords } from '../../data';
import viewer from '../viewer/viewer.module.css';
import { linkFor, openLink, type Problem, problemWords } from './api';
import { cleanCopy } from './clean';
import { Preview } from './Preview';
import styles from './sharing.module.css';
import { type Added, describe, takeItem, takePaper } from './take';

type State = { is: 'opening' } | { is: 'problem'; problem: Problem } | { is: 'open'; copy: Shared; expiresAt: number };
const contact = owner.contact as string | null;

/** What a shared link opens. Anyone could have made it, so it is only shown until the student adds it. */
export default function SharedPage() {
  const code = useLocation().hash.slice(1);
  return <OneLink key={code} code={code} />;
}

function OneLink({ code }: { code: string }) {
  const navigate = useNavigate();
  const { date } = useDates();
  const { one } = useWords();
  const [state, setState] = useState<State>({ is: 'opening' });
  const [adding, setAdding] = useState(false);
  const look = useCallback(async () => {
    setState({ is: 'opening' });
    if (!isShareCode(code)) return setState({ is: 'problem', problem: 'not_found' });
    const answer = await openLink(code);
    if (!answer.ok) return setState({ is: 'problem', problem: answer.problem });
    const copy = cleanCopy(answer.copy);
    setState(copy ? { is: 'open', copy, expiresAt: answer.expiresAt } : { is: 'problem', problem: 'not_found' });
  }, [code]);
  useEffect(() => void look(), [look]);
  const leave = () => (((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0 ? void navigate(-1) : void navigate(paths.today, { replace: true }));

  const title = state.is === 'open' ? state.copy.title : 'Shared with you';
  const again = state.is === 'problem' && state.problem !== 'not_found';
  return (
    <div className={viewer.window}>
      <title>{`${title} · UniNote`}</title>
      <header className={viewer.top}>
        <IconButton icon={IconBack} label="Close without adding" onClick={leave} />
        <div className={viewer.name}><h1>{title}</h1>{state.is === 'open' && <p>Shared with you · {describe(state.copy).replace('Setup', `Setup of a ${one}`)}</p>}</div>
        {state.is === 'open' && <Button variant="primary" onClick={() => setAdding(true)}>Add to mine</Button>}
      </header>
      <div className={styles.scroll}>
        <div className={styles.page}>
          {state.is === 'opening' && <Progress label="Opening what was shared" />}
          {state.is === 'problem' && (
            <div role="alert">
              <EmptyState
                icon={state.problem === 'offline' ? IconOffline : state.problem === 'not_found' ? IconLink : IconAlert} title={state.problem === 'not_found' ? 'There is nothing here' : 'This could not be opened'}
                action={again ? <Button onClick={() => void look()}>Try again</Button> : <Button onClick={() => void navigate(paths.today, { replace: true })}>Go to UniNote</Button>}
              >
                {problemWords(state.problem)}
              </EmptyState>
            </div>
          )}
          {state.is === 'open' && (
            <>
              <p className={styles.notice}>Another person made this, and UniNote has not checked it. Nothing is added to your notes unless you choose to.{installHint()}</p>
              <Preview copy={state.copy} />
              <Report link={linkFor(code)} until={date(new Date(state.expiresAt).toLocaleDateString('en-CA'))} />
            </>
          )}
        </div>
      </div>
      {adding && state.is === 'open' && <TakeDialog copy={state.copy} onClose={() => setAdding(false)} />}
    </div>
  );
}

/** On an iPhone or iPad, the app on the Home Screen has a library of its own, which Safari cannot reach. */
function installHint() {
  const apple = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!apple || matchMedia('(display-mode: standalone)').matches) return null;
  return ' If you have UniNote on your Home Screen, copy this link, open UniNote there, tap Add, then Something shared with you.';
}

function Report({ link, until }: { link: string; until: string }) {
  const mail = contact && `mailto:${contact}?subject=${encodeURIComponent('Report a shared copy')}&body=${encodeURIComponent(`This link should be looked at:\n${link}\n\nWhat is wrong with it:\n`)}`;
  return (
    <details className={styles.report}>
      <summary>Report this copy</summary>
      {mail
        ? <p>If this breaks the law, copies someone&apos;s work without permission or is meant to harm someone, tell us at <a href={mail}>{contact}</a>. Include the link and say what is wrong.</p>
        : <p>There is no address for reports yet. Tell the person who sent it to you, who can end the link.</p>}
      <p className={styles.quiet}>The link ends by itself on {until}.</p>
    </details>
  );
}

function TakeDialog({ copy, onClose }: { copy: Shared; onClose: () => void }) {
  const db = useDb();
  const toast = useToast();
  const navigate = useNavigate();
  const { papers } = useLibrary();
  const { one } = useWords();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const take = async (run: () => Promise<Added>) => {
    if (busy) return;
    setBusy(true);
    try {
      const { to, undo } = await run();
      void keepStorage();
      toast({ text: `${copy.title} added`, undo: () => {
        void navigate(paths.today, { replace: true });
        return undo();
      } });
      void navigate(to, { replace: true });
    } catch (reason) {
      console.error(reason);
      setError('It could not be saved. The device may be full. Free some space and try again.');
      setBusy(false);
    }
  };
  if (copy.kind === 'paper') {
    const same = papers.some((p) => p.name.toLowerCase() === copy.title.toLowerCase());
    return (
      <Dialog open onClose={onClose} title={`Add ${copy.title}?`} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={busy} onClick={() => void take(() => takePaper(db, copy))}>Add</Button></>}>
        <div className={styles.share}>
          <p>{same ? `You already have ${copy.title}. This adds a second one next to it, and changes nothing in yours.` : `This adds ${copy.title} to your ${one} list. Check the dates against what your teachers say.`}</p>
          <div role="alert">{error && <p className={styles.problem}><IconAlert />{error}</p>}</div>
        </div>
      </Dialog>
    );
  }
  const addNew = () => (name.trim() ? void take(() => takeItem(db, copy, { newPaper: name.trim() })) : setError('Give it a name, such as a code or a title.'));
  return (
    <Dialog open onClose={onClose} title={papers.length ? 'Where does it go?' : `Which ${one} is it for?`} onSubmit={addNew} footer={<><Button onClick={onClose}>Cancel</Button><Button type="submit" variant={papers.length ? 'secondary' : 'primary'} disabled={busy}>Add to a new {one}</Button></>}>
      <div className={styles.share}>
        {papers.length > 0 && (
          <ul className={styles.papers}>
            {papers.map((p) => <li key={p.id}><ListRow title={p.name} detail={p.title} lead={<PaperDot colour={p.colour} />} onClick={() => void take(() => takeItem(db, copy, { paperId: p.id }))} /></li>)}
          </ul>
        )}
        <TextField label={papers.length ? `Or a new ${one}` : 'Name or code'} placeholder="COMPX101" value={name} maxLength={60} autoComplete="off" error={error} onChange={(e) => (setName(e.target.value), setError(null))} {...(papers.length ? {} : { 'data-autofocus': true })} />
      </div>
    </Dialog>
  );
}
