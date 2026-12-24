import { AiError } from '@uninote/ai';
import { Button, Dialog, Progress, SegmentedControl, TextField, useToast } from '@uninote/ui';
import { useState } from 'react';
import { Link } from 'react-router';
import { paths } from '../../app/paths';
import styles from './ask.module.css';
import { type Choice, GEMINI_OFFERED } from './service';
import { useAi } from './useAi';
import { clock, problemWords } from './words';

const NAMES: Record<Choice, string> = { builtin: 'Free AI', gemini: 'Your Gemini key' };

export default function AiSettings() {
  const { ai, engine, hasKey, agreed, state } = useAi();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const allowance = state?.ok ? state.allowance : undefined;
  const left = allowance ? Math.round((allowance.left / Math.max(1, allowance.limit)) * 100) : 0;
  return (
    <div className={styles.settings}>
      <p>Ask, Make and Scan use AI. Nothing is sent until you use one of them and agree. The rest of UniNote works without it.</p>
      {hasKey && <SegmentedControl label="Which AI to use" value={engine} onChange={(e) => void ai.use(e)} options={[{ value: 'builtin', label: NAMES.builtin }, { value: 'gemini', label: NAMES.gemini }]} />}
      {engine === 'builtin' && (
        <div className={styles.box} role="status">
          {!state ? <p>Checking.</p> : state.ok ? (
            allowance ? <><Progress label="Left of your free AI today" value={left / 100} /><p className={styles.quiet}>It starts again at {clock(allowance.resetsAt)}. Everyone using UniNote shares what is free, so each person gets a part of it.</p></> : <p>Ready to use.</p>
          ) : state.reason === 'signed-out' ? <p><Link to={paths.settings('account')}>Sign in with Google</Link> to get a share of the free AI each day.</p>
            : state.reason === 'allowance-used' ? <p>{state.everyone ? 'Today\'s free AI is used up for everyone.' : 'You have used today\'s free AI.'} It starts again at {clock(state.resetsAt)}.</p>
            : state.reason === 'offline' ? <p>You are offline. AI needs a connection.</p>
            : state.reason === 'not-on-desktop' ? <p>The free AI is not in the desktop app yet. Open UniNote in your browser to use it.</p>
            : <p>The free AI is not switched on yet.</p>}
        </div>
      )}
      {agreed[engine] && (
        <div className={styles.setting}>
          <p>You agreed on {new Date(agreed[engine]).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })} to send what AI needs to {engine === 'gemini' ? 'Google' : 'UniNote\'s server and Cloudflare'}.</p>
          <Button onClick={() => void ai.withdraw(engine).then(() => toast({ text: 'You will be asked again before anything is sent', undo: () => ai.agree(engine) }))}>Take back</Button>
        </div>
      )}
      {GEMINI_OFFERED && (
        <div className={styles.setting}>
          <div>
            <h3>Your own Gemini key</h3>
            <p className={styles.quiet}>{hasKey ? 'Kept on this device only. It is never synced, and never sent to UniNote.' : 'For more than the free share. Google makes the key and sets its own limits and terms. You must be 18 or older.'}</p>
          </div>
          {hasKey
            ? <Button onClick={() => void ai.removeKey().then(() => toast({ text: 'Key removed from this device' }))}>Remove key</Button>
            : <Button onClick={() => setAdding(true)}>Add a key</Button>}
        </div>
      )}
      {adding && <AddKey onClose={() => setAdding(false)} />}
    </div>
  );
}

function AddKey({ onClose }: { onClose: () => void }) {
  const { ai } = useAi();
  const toast = useToast();
  const [key, setKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const clean = key.trim();
    if (!/^[\w.-]{20,300}$/.test(clean)) return setError('That does not look like a key. Copy all of it from Google AI Studio.');
    setBusy(true);
    setError(null);
    try {
      await ai.saveKey(clean);
      toast({ text: 'Key saved on this device' });
      onClose();
    } catch (reason) {
      setBusy(false);
      setError(reason instanceof AiError && reason.problem === 'key' ? 'Google did not accept this key. A new key can take a minute to start working.' : problemWords(reason));
    }
  };
  return (
    <Dialog
      open onClose={onClose} title="Add your Gemini key" onSubmit={() => void save()}
      footer={<><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={busy}>{busy ? 'Checking' : 'Save key'}</Button></>}
    >
      <div className={styles.settings}>
        <p>Make a key in <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">Google AI Studio</a>, then paste it here. It is checked with Google, and kept on this device only.</p>
        <p>Google says who may use a key, and that a free one may have what you send read by people there. <a href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noopener noreferrer">Read Google&apos;s terms</a></p>
        <TextField label="Key" type="password" autoComplete="off" spellCheck={false} data-autofocus value={key} onChange={(e) => setKey(e.target.value)} error={error} hint="Treat it like a password. Anyone who has it can use your Google limits." />
      </div>
    </Dialog>
  );
}
