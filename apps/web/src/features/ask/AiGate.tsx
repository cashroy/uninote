import type { AiAvailability } from '@uninote/ai';
import { Button, buttonClass, Progress } from '@uninote/ui';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { paths } from '../../app/paths';
import styles from './ask.module.css';
import { type Choice, CLAUDE_OFFERED, GEMINI_OFFERED } from './service';
import { useAi } from './useAi';
import { clock } from './words';

type Unavailable = Extract<AiAvailability, { ok: false }>;
const words = (state: Unavailable): { title: string; text: string; action?: 'sign-in' | 'again' } => {
  switch (state.reason) {
    case 'signed-out': return { title: 'Sign in to use the free AI', text: 'Signing in with Google gives you a share of the free AI each day. Everything else in UniNote works without it.', action: 'sign-in' };
    case 'offline': return { title: 'You are offline', text: 'AI needs a connection. Everything you have saved still works, and this comes back by itself once you are online.', action: 'again' };
    case 'allowance-used': return state.everyone
      ? { title: 'Today\'s free AI is used up', text: `Everyone using UniNote shares it. It starts again at ${clock(state.resetsAt)}.`, action: 'again' }
      : { title: 'You have used today\'s free AI', text: `Your share starts again at ${clock(state.resetsAt)}.`, action: 'again' };
    default: return { title: 'The free AI is not switched on yet', text: 'Everything else in UniNote works without it.', action: 'again' };
  }
};

/** Shows its children once AI can be used and the student has agreed. Until then it says what is missing. */
export function AiGate({ children, onLeave }: { children: ReactNode; onLeave?: () => void }) {
  const { ai, engine, agreed, state } = useAi();
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    // Most of the time the answer comes at once, and a flash of progress would only distract.
    const timer = setTimeout(() => setWaiting(true), 400);
    return () => clearTimeout(timer);
  }, []);
  if (!state) return waiting ? <Progress label="Checking whether AI can be used" /> : null;
  if (!state.ok) {
    const { title, text, action } = words(state);
    return (
      <div className={styles.notice} role="status">
        <h3>{title}</h3>
        <p>{text}</p>
        <div className={styles.buttons}>
          {action === 'sign-in' && <Link to={paths.settings('account')} className={buttonClass()} onClick={onLeave}>Sign in</Link>}
          {action === 'again' && <Button onClick={() => void ai.look()}>Check again</Button>}
          {GEMINI_OFFERED && state.reason !== 'offline' && <Link to={paths.settings('ai')} className={buttonClass({ variant: 'quiet' })} onClick={onLeave}>{CLAUDE_OFFERED ? 'Use a key of your own' : 'Use your own Gemini key'}</Link>}
        </div>
      </div>
    );
  }
  return agreed[engine] ? <>{children}</> : <Consent engine={engine} />;
}

const OUTSIDE = { target: '_blank', rel: 'noopener noreferrer' } as const;

/** Asked once for each service, before anything is sent to it. */
function Consent({ engine }: { engine: Choice }) {
  const { ai } = useAi();
  const [adult, setAdult] = useState(false);
  const [missing, setMissing] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const gemini = engine === 'gemini';
  const claude = engine === 'claude';
  return (
    <section className={styles.notice} aria-labelledby="ai-consent">
      <h3 id="ai-consent" ref={heading}>Before anything is sent</h3>
      <dl className={styles.terms}>
        <div><dt>What is sent</dt><dd>What you ask, and the pages of your documents it needs. For a scan or handwriting, a picture of it.{gemini ? ' For a transcript, the recording.' : ''} Only when you ask for something.</dd></div>
        {gemini
          ? <div><dt>Where it goes</dt><dd>From this device to Google, with your own key. UniNote never sees it. Any cost is between you and Google.</dd></div>
          : claude
          ? <div><dt>Where it goes</dt><dd>From this computer to Anthropic, with your own key. UniNote&apos;s server never sees it. Anthropic charges you for each request, by how much is read and written.</dd></div>
          : <div><dt>Where it goes</dt><dd>Through UniNote&apos;s server to Cloudflare, which runs the AI. UniNote keeps no copy, and Cloudflare says it does not keep it or train on it. Your name and email are not passed on.</dd></div>}
        {gemini && <div><dt>What Google does with it</dt><dd>With a free key, Google may use it to improve its products, and people there may read it. So send nothing private. In the UK, the European Economic Area and Switzerland, Google asks for a paid key. <a href="https://ai.google.dev/gemini-api/terms" {...OUTSIDE}>Read Google&apos;s terms</a></dd></div>}
        {claude && <div><dt>What Anthropic does with it</dt><dd>Anthropic says it does not train on what comes in with a key, and usually deletes it within 30 days. It keeps what breaks its rules for longer. <a href="https://platform.claude.com/docs/en/manage-claude/api-and-data-retention" {...OUTSIDE}>Read what Anthropic keeps</a></dd></div>}
        <div><dt>What to watch for</dt><dd>AI makes mistakes, so check it against the source. Some teachers do not allow AI, or sending their material to it. That is yours to check.</dd></div>
      </dl>
      {gemini && (
        <div>
          <label className={styles.tick}><input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} aria-describedby={missing && !adult ? 'ai-adult' : undefined} /><span>I am 18 or older, which Google requires</span></label>
          <div role="alert">{missing && !adult && <p id="ai-adult" className="u-field__error">Tick this first. Google does not allow anyone younger to use a key.</p>}</div>
        </div>
      )}
      <div className={styles.buttons}>
        <Button onClick={() => (gemini && !adult ? setMissing(true) : void ai.agree(engine))}>Agree and continue</Button>
      </div>
    </section>
  );
}
