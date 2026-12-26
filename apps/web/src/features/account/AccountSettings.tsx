import type { SyncError, Usage } from '@uninote/sync';
import { Button, Card, Dialog, IconAccount, IconAlert, IconPapers, ListRow, Progress, SegmentedControl, useToast } from '@uninote/ui';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useLibrary, useWords } from '../../data';
import styles from './account.module.css';
import type { SignInResult } from './google';
import type { Contents } from './service';
import { useAccount } from './useAccount';
import { ago, SIGN_IN_PROBLEMS, size, troubleWith } from './words';

const RESULTS: readonly string[] = ['ok', 'cancelled', 'drive', 'failed', 'expired'];

export default function AccountSettings() {
  const account = useAccount();
  const { service, phase, choice, problem, others } = account;
  const [params, setParams] = useSearchParams();
  const result = params.get('signin');

  // Google's answer comes in the address. Take it out, so that a reload does not repeat it.
  const handled = useRef(false);
  useEffect(() => {
    if (!result || handled.current) return;
    handled.current = true;
    setParams({}, { replace: true });
    if (RESULTS.includes(result)) void service.returned(result as SignInResult);
  }, [result, service, setParams]);

  if (phase === 'loading') return null;
  return (
    <>
      {phase === 'signed-in' ? <SignedIn /> : <SignedOut />}
      <div role="status">
        {problem && <p className={styles.problem}><IconAlert />{SIGN_IN_PROBLEMS[problem]}</p>}
      </div>
      {choice && <ChoiceDialog />}
      <Where signedIn={phase === 'signed-in'} />
      {others.length > 0 && (
        <div className={styles.libraries}>
          <h3>Also on this device</h3>
          {others.map((l) => (
            <ListRow
              key={l.name} icon={IconPapers} title={l.account?.email ?? 'Notes made without signing in'}
              trail={<Button size="sm" aria-label={`Open ${l.account?.email ?? 'notes made without signing in'}`} onClick={() => void service.openLibrary(l.name)}>Open</Button>}
            />
          ))}
        </div>
      )}
    </>
  );
}

function SignedOut() {
  const { service, phase, account } = useAccount();
  const waiting = phase === 'signing-in';
  return (
    <>
      <p className={styles.lead}>
        {account
          ? `You are signed out. The notes on this device belong to ${account.email} and are only here until you sign in again.`
          : 'Everything works without an account. Sign in with Google to have the same notes on your phone and computer, with a copy in your own Google Drive.'}
      </p>
      <div className={styles.actions}>
        <Button variant="primary" icon={IconAccount} disabled={waiting} onClick={() => void service.signIn()}>
          {waiting ? 'Signing in' : account ? 'Sign in again' : 'Sign in with Google'}
        </Button>
        {waiting && window.uninote && <Button variant="plain" onClick={() => service.cancelSignIn()}>Cancel</Button>}
      </div>
      {waiting && window.uninote && <p className={styles.hint}>Finish signing in with the browser that just opened.</p>}
    </>
  );
}

function SignedIn() {
  const { service, account, sync, keepOffline } = useAccount();
  const toast = useToast();
  const [now, setNow] = useState(() => Date.now());
  const [usage, setUsage] = useState<Usage>();
  const [open, setOpen] = useState<'sign-out' | 'erase' | null>(null);
  const last = sync.status === 'off' ? null : sync.lastSyncedAt;
  const trouble = troubleWith(sync);
  // Before the first sync there is nothing to be up to date with.
  const syncing = sync.status === 'syncing' || (sync.status === 'idle' && !last);
  const idle = sync.status === 'idle';

  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [last]);
  // Once when the page opens, and again when the first sync has finished.
  const counted = useRef(false);
  useEffect(() => {
    if (!idle || !last || counted.current) return;
    counted.current = true;
    service.usage().then(setUsage, () => undefined);
  }, [idle, last, service]);

  const fixes = {
    'sign-in': { label: 'Sign in again', run: () => service.signIn() },
    retry: { label: 'Try again', run: () => service.syncNow() },
    resume: { label: 'Turn sync back on', run: () => service.resume() },
    follow: { label: 'Open the notes of the signed-in account', run: () => service.followSignIn() },
  };
  const notes = sync.status === 'idle' ? sync.notes : null;

  return (
    <>
      <div className={styles.who}>
        <span aria-hidden className={styles.initial}>{(account?.name || account?.email || '?')[0]!.toUpperCase()}</span>
        <span>
          <span className={styles.name}>{account?.name || account?.email}</span><br />
          <span className={styles.hint}>{account?.email}</span>
        </span>
      </div>

      {trouble && (
        <Card className={styles.box} role="status">
          <h3>{trouble.title}</h3>
          <p>{trouble.text}</p>
          {trouble.fix && (
            <div className={styles.actions}>
              <Button variant="primary" onClick={() => void fixes[trouble.fix!].run()}>{fixes[trouble.fix].label}</Button>
              {trouble.fix === 'follow' && <Button onClick={() => void service.signIn()}>Sign in as {account?.email}</Button>}
            </div>
          )}
        </Card>
      )}

      <dl className={styles.facts}>
        <div>
          <dt>Sync</dt>
          <dd><span role="status">
            {syncing ? 'Syncing'
              : sync.status === 'offline' ? (sync.waiting ? 'Offline. Changes are waiting' : 'Offline')
              : trouble ? (sync.status === 'error' && sync.waiting ? 'Changes are waiting' : 'Stopped')
              : sync.status === 'idle' && sync.waiting ? 'Changes are waiting' : 'Up to date'}
          </span></dd>
        </div>
        <div><dt>Last synced</dt><dd>{last ? ago(last, now) : 'Not yet'}</dd></div>
        {usage && <div><dt>UniNote uses</dt><dd>{size(usage.records + usage.files)} of your Drive</dd></div>}
        {usage && usage.limit !== null && <div><dt>Free in your Drive</dt><dd>{size(Math.max(0, usage.limit - usage.usage))} of {size(usage.limit)}</dd></div>}
      </dl>
      {sync.status === 'syncing' && sync.total !== null && sync.total > 0 && (
        <div className={styles.box}><Progress label={`Checking files, ${sync.done} of ${sync.total}`} value={sync.done / sync.total} /></div>
      )}
      {notes?.needsUpdate && <p className={styles.problem}><IconAlert />Another device has a newer UniNote. Update this one to see everything.</p>}
      {!!notes?.failedFiles && <p className={styles.problem}><IconAlert />{notes.failedFiles === 1 ? 'One file' : `${notes.failedFiles} files`} could not be copied to Drive. UniNote will try again.</p>}
      {!!notes?.filesElsewhere && <p className={styles.hint}>{notes.filesElsewhere === 1 ? 'One file is' : `${notes.filesElsewhere} files are`} still on another device. Open UniNote there to send {notes.filesElsewhere === 1 ? 'it' : 'them'}.</p>}

      {trouble?.fix !== 'retry' && trouble?.fix !== 'resume' && (
        <div className={styles.actions}>
          <Button disabled={syncing || !!trouble} onClick={() => void service.syncNow()}>Sync now</Button>
        </div>
      )}

      <div className={styles.setting}>
        <div>
          <p className={styles.name}>Files on this device</p>
          <p className={styles.hint}>{keepOffline ? 'Every file is kept here, ready to use offline.' : 'Files from other devices download when you open them.'}</p>
        </div>
        <SegmentedControl
          label="Files on this device" options={[{ value: 'open', label: 'When opened' }, { value: 'all', label: 'Keep all' }]}
          value={keepOffline ? 'all' : 'open'} onChange={(v) => void service.setKeepOffline(v === 'all')}
        />
      </div>

      <div className={styles.setting}>
        <Button onClick={() => setOpen('sign-out')}>Sign out</Button>
        <Button variant="quiet" disabled={!!trouble && trouble.fix !== 'retry'} onClick={() => setOpen('erase')}>Delete everything from Drive</Button>
      </div>
      {open === 'sign-out' && <SignOutDialog onClose={() => setOpen(null)} />}
      {open === 'erase' && (
        <EraseDialog
          onClose={(done) => {
            setOpen(null);
            if (done) toast({ text: 'UniNote’s data was deleted from your Drive. Your notes are still on this device.' });
          }}
        />
      )}
    </>
  );
}

function SignOutDialog({ onClose }: { onClose: () => void }) {
  const { service, account } = useAccount();
  const toast = useToast();
  const [remove, setRemove] = useState(false);
  const [step, setStep] = useState<'ask' | 'busy' | 'unsaved'>('ask');
  const [error, setError] = useState('');

  const go = async (sure: boolean) => {
    setError('');
    setStep('busy');
    try {
      if (remove && !sure && !(await service.allSaved())) return setStep('unsaved');
      const { revoked } = await service.signOut({ removeNotes: remove });
      onClose();
      toast(revoked
        ? { text: 'Signed out' }
        : { text: 'Signed out here, but Google could not be reached. You can remove UniNote at myaccount.google.com/connections.', duration: null });
    } catch (reason) {
      setStep('ask');
      setError((reason as SyncError).problem === 'offline' ? 'You are offline, and signing out needs the internet. Try again when you are connected.' : 'Signing out did not work. Try again.');
    }
  };

  const busy = step === 'busy';
  return (
    <Dialog
      open onClose={onClose} title={step === 'unsaved' ? 'Some changes are not in Drive yet' : 'Sign out'}
      footer={
        <>
          <Button variant="plain" onClick={onClose}>Cancel</Button>
          {step === 'unsaved'
            ? <Button onClick={() => void go(true)}>Remove them anyway</Button>
            : <Button variant="primary" disabled={busy} onClick={() => void go(false)}>{busy ? 'Signing out' : 'Sign out'}</Button>}
        </>
      }
    >
      {step === 'unsaved' ? (
        <p>If you remove the notes from this device now, those changes are gone for good. Cancel, let UniNote finish syncing, then sign out.</p>
      ) : (
        <div className={styles.stack}>
          <fieldset className={styles.pick} disabled={busy}>
            <legend>Notes on this device</legend>
            <Option checked={!remove} onPick={() => setRemove(false)} title="Keep them" detail="Carry on here without syncing. Good for your own device." />
            <Option checked={remove} onPick={() => setRemove(true)} title="Remove them" detail="They stay in your Drive. Good for a shared computer." />
          </fieldset>
          <p className={styles.hint}>
            Google ends UniNote’s access for {account?.email} everywhere, so your other devices will ask you to sign in again.
          </p>
          <div role="alert">{error && <p className={styles.problem}><IconAlert />{error}</p>}</div>
        </div>
      )}
    </Dialog>
  );
}

function Option({ title, detail, checked, onPick }: { title: string; detail: string; checked: boolean; onPick: () => void }) {
  return (
    <label className={styles.option}>
      <input type="radio" name="notes-here" checked={checked} onChange={onPick} />
      <span className={styles.name}>{title}<br /><span className={styles.hint}>{detail}</span></span>
    </label>
  );
}

function EraseDialog({ onClose }: { onClose: (done: boolean) => void }) {
  const { service, account } = useAccount();
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <Dialog
      open onClose={() => !busy && onClose(false)} title="Delete everything from Drive"
      footer={
        <>
          <Button variant="plain" disabled={busy} onClick={() => onClose(false)}>Cancel</Button>
          <Button
            disabled={!sure || busy}
            onClick={async () => {
              setBusy(true);
              setError('');
              try {
                await service.eraseDrive();
                onClose(true);
              } catch {
                setBusy(false);
                setError('Not everything was deleted. Check your connection and try again. It carries on from where it stopped.');
              }
            }}
          >
            {busy ? 'Deleting' : 'Delete from Drive'}
          </Button>
        </>
      }
    >
      <div className={styles.stack}>
        <p>This deletes what UniNote keeps in the Drive of {account?.email}:</p>
        <dl className={styles.stack}>
          <div><dt className={styles.name}>Your synced notes, plans and grades</dt><dd className={styles.hint}>Deleted for good. This cannot be undone.</dd></div>
          <div><dt className={styles.name}>The UniNote folder, with anything else you put in it</dt><dd className={styles.hint}>Moved to your Drive bin. Google empties it after 30 days.</dd></div>
        </dl>
        <p>Notes on this device and your other devices stay where they are, and sync turns off. Anything that is only in Drive will be lost, such as files you have not opened on this device.</p>
        <label className={styles.option}>
          <input type="checkbox" checked={sure} disabled={busy} onChange={(e) => setSure(e.target.checked)} />
          <span className={styles.name}>I understand this cannot be undone</span>
        </label>
        <div role="alert">{error && <p className={styles.problem}><IconAlert />{error}</p>}</div>
      </div>
    </Dialog>
  );
}

function ChoiceDialog() {
  const { service, choice } = useAccount();
  const { one, many } = useWords();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!choice) return null;
  const run = (work: () => Promise<void>) => async () => {
    setBusy(true);
    setFailed(false);
    try {
      await work();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };
  const { email } = choice.account;
  const error = <div role="alert">{failed && <p className={styles.problem}><IconAlert />That did not work, and nothing was lost. Try again.</p>}</div>;
  const cancel = <Button variant="plain" disabled={busy} onClick={run(() => service.cancelChoice())}>Cancel sign-in</Button>;
  const close = () => !busy && void run(() => service.cancelChoice())();
  if (choice.kind === 'other-person') {
    return (
      <Dialog
        open onClose={close} title="These notes are someone else’s"
        footer={<>{cancel}<Button variant="primary" disabled={busy} onClick={run(() => service.openOwnLibrary())}>Open notes for {email}</Button></>}
      >
        <div className={styles.stack}>
          <p>The notes on this device belong to {choice.owner || 'another Google account'}. You signed in as {email}.</p>
          <p>UniNote keeps them apart. Theirs stay on this device and can be opened again from this page.</p>
          {error}
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog
      open onClose={close} title="Add these notes to your account?"
      footer={
        <>
          {cancel}
          <Button disabled={busy} onClick={run(() => service.openOwnLibrary())}>Keep separate</Button>
          <Button variant="primary" disabled={busy} onClick={run(() => service.addToAccount())}>Add them</Button>
        </>
      }
    >
      <div className={styles.stack}>
        <p>{email} already has notes in UniNote, and this device has {list(choice.here, one, many)} made before you signed in.</p>
        <p>Add them if they are yours. If someone else uses this device, keep them separate: they stay here and can be opened from this page.</p>
        {error}
      </div>
    </Dialog>
  );
}

function list(c: Contents, one: string, many: string): string {
  const count = (n: number, single: string, plural: string) => (n ? [`${n} ${n === 1 ? single : plural}`] : []);
  const parts = [...count(c.papers, one, many), ...count(c.notes, 'note', 'notes'), ...count(c.files, 'file', 'files'), ...count(c.tasks, 'task', 'tasks')];
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : (parts[0] ?? 'some work');
}

/** What is stored where, in plain words. */
function Where({ signedIn }: { signedIn: boolean }) {
  const { many } = useWords();
  const { settings } = useLibrary();
  const row = (name: string, text: ReactNode) => <div key={name}><dt>{name}</dt><dd>{text}</dd></div>;
  return (
    <div className={styles.where}>
      <h3>{signedIn ? 'What is stored where' : 'What signing in stores'}</h3>
      <dl key={settings.paperWord}>
        {row('On this device', 'Everything you make, always. The app never needs the internet to open your notes.')}
        {row('In your Google Drive', `Files you add go in a UniNote folder you can open yourself, sorted by ${many} and weeks. Notes, tasks and grades sync through a hidden folder that only UniNote can read.`)}
        {row('With UniNote', window.uninote ? 'Nothing. The app talks to Google directly.' : 'Nothing about your studies. Our server helps with signing in and keeps no list of users.')}
      </dl>
      <p className={styles.hint} style={{ marginTop: 12 }}>UniNote can only see files it made itself, never the rest of your Drive.</p>
    </div>
  );
}
