import { AiError, CLAUDE_MODELS, type ClaudeModel } from '@uninote/ai';
import { Button, Dialog, Progress, SegmentedControl, Select, TextField, useToast } from '@uninote/ui';
import { useState } from 'react';
import styles from './ask.module.css';
import { type Choice, CLAUDE_OFFERED, GEMINI_OFFERED, type KeyOwner } from './service';
import { useAi } from './useAi';
import { clock, OWNERS, problemWords } from './words';

const NAMES: Record<Choice, string> = { builtin: 'Free AI', gemini: 'Your Gemini key', claude: 'Your Claude key' };
const SENT_TO: Record<Choice, string> = { builtin: 'UniNote\'s server and Cloudflare', gemini: 'Google', claude: 'Anthropic' };
const dollars = (n: number) => `$${n < 1 ? n.toFixed(2) : n}`;

export default function AiSettings() {
  const { ai, engine, hasKey, hasClaudeKey, claudeModel, forNow, agreed, state } = useAi();
  const toast = useToast();
  const [adding, setAdding] = useState<KeyOwner | null>(null);
  const allowance = state?.ok ? state.allowance : undefined;
  const left = allowance ? Math.round((allowance.left / Math.max(1, allowance.limit)) * 100) : 0;
  const choices: Choice[] = ['builtin', ...(hasKey ? ['gemini' as const] : []), ...(hasClaudeKey ? ['claude' as const] : [])];
  const model = CLAUDE_MODELS.find((m) => m.id === claudeModel)!;

  const key = (owner: KeyOwner, has: boolean, why: string) => (
    <div className={styles.setting}>
      <div>
        <h3>Your own {OWNERS[owner].name} key</h3>
        <p className={styles.quiet}>
          {!has ? why
            : forNow.includes(owner) ? 'This computer has nowhere safe to keep it, so it is forgotten when you close UniNote.'
            : 'Kept on this device only. It is never synced, and never sent to UniNote.'}
        </p>
      </div>
      {has
        ? <Button aria-label={CLAUDE_OFFERED ? `Remove ${OWNERS[owner].name} key` : undefined} onClick={() => void ai.removeKey(owner).then(() => toast({ text: 'Key removed from this device' }))}>Remove key</Button>
        : <Button aria-label={CLAUDE_OFFERED ? `Add a ${OWNERS[owner].name} key` : undefined} onClick={() => setAdding(owner)}>Add a key</Button>}
    </div>
  );

  return (
    <div className={styles.settings}>
      <p>Ask, Make and Scan use AI. Nothing is sent until you use one of them and agree. The rest of UniNote works without it.</p>
      {choices.length > 1 && <SegmentedControl label="Which AI to use" value={engine} onChange={(e) => void ai.use(e)} options={choices.map((value) => ({ value, label: NAMES[value] }))} />}
      {engine === 'builtin' && (
        <div className={styles.box} role="status">
          {!state ? <p>Checking.</p> : state.ok ? (
            allowance ? <><Progress label="Left of your free AI today" value={left / 100} /><p className={styles.quiet}>It starts again at {clock(allowance.resetsAt)}. Everyone using UniNote shares what is free, so each person gets a part of it.</p></> : <p>Ready to use.</p>
          ) : state.reason === 'signed-out' ? <p>Sign in with Google, under Account and sync, to get a share of the free AI each day.</p>
            : state.reason === 'allowance-used' ? <p>{state.everyone ? 'Today\'s free AI is used up for everyone.' : 'You have used today\'s free AI.'} It starts again at {clock(state.resetsAt)}.</p>
            : state.reason === 'offline' ? <p>You are offline. AI needs a connection.</p>
            : <p>The free AI is not switched on yet.</p>}
        </div>
      )}
      {engine === 'claude' && (
        <Select<ClaudeModel>
          label="Which Claude" value={claudeModel} onChange={(m) => void ai.useClaudeModel(m)} options={CLAUDE_MODELS.map((m) => ({ value: m.id, label: `${m.name}. ${m.about}` }))}
          hint={`Anthropic charges about ${dollars(model.input)} for each million tokens read and ${dollars(model.output)} for each million written, in US dollars. A page is about 700 tokens.`}
        />
      )}
      {agreed[engine] && (
        <div className={styles.setting}>
          <p>You agreed on {new Date(agreed[engine]).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })} to send what AI needs to {SENT_TO[engine]}.</p>
          <Button onClick={() => void ai.withdraw(engine).then(() => toast({ text: 'You will be asked again before anything is sent', undo: () => ai.agree(engine) }))}>Take back</Button>
        </div>
      )}
      {GEMINI_OFFERED && key('gemini', hasKey, 'For more than the free share. Google makes the key and sets its own limits and terms. You must be 18 or older.')}
      {CLAUDE_OFFERED && key('claude', hasClaudeKey, 'Optional. You need an account with credit in the Claude Console, and Anthropic charges you for what you use. A Claude subscription does not work here, because Anthropic does not let other apps use one.')}
      {adding && <AddKey owner={adding} onClose={() => setAdding(null)} />}
    </div>
  );
}

function AddKey({ owner, onClose }: { owner: KeyOwner; onClose: () => void }) {
  const { ai } = useAi();
  const toast = useToast();
  const { company, name, place, address } = OWNERS[owner];
  const [key, setKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const clean = key.trim();
    if (!/^[\w.-]{20,300}$/.test(clean)) return setError(`That does not look like a key. Copy all of it from ${place}.`);
    setBusy(true);
    setError(null);
    try {
      await ai.saveKey(owner, clean);
      toast({ text: 'Key saved on this device' });
      onClose();
    } catch (reason) {
      setBusy(false);
      if (reason instanceof AiError) reason.engine = owner;
      setError(reason instanceof AiError && reason.problem === 'key' ? `${company} did not accept this key. A new key can take a minute to start working.` : problemWords(reason));
    }
  };
  return (
    <Dialog
      open onClose={onClose} title={`Add your ${name} key`} onSubmit={() => void save()}
      footer={<><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={busy}>{busy ? 'Checking' : 'Save key'}</Button></>}
    >
      <div className={styles.settings}>
        <p>Make a key in <a href={address} target="_blank" rel="noopener noreferrer">{place}</a>, then paste it here. It is checked with {company}, and kept on this device only.</p>
        {owner === 'gemini'
          ? <p>Google says who may use a key, and that a free one may have what you send read by people there. <a href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noopener noreferrer">Read Google&apos;s terms</a></p>
          : <p>Anthropic charges you for each request. Set a spending limit there first, so that nothing can surprise you.</p>}
        <TextField label="Key" type="password" autoComplete="off" spellCheck={false} data-autofocus value={key} onChange={(e) => setKey(e.target.value)} error={error} hint={`Treat it like a password. Anyone who has it can use your ${name} account.`} />
      </div>
    </Dialog>
  );
}
