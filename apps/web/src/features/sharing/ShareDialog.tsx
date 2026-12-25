import type { Share } from '@uninote/core';
import { MAX_SHARE_BYTES, sharedBytes } from '@uninote/core/share';
import { Button, buttonClass, Dialog, IconAlert, IconCopy, IconShare, Progress, TextField, useToast } from '@uninote/ui';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { paths } from '../../app/paths';
import { useDates, useDb, useLive } from '../../data';
import { useAccount } from '../account/useAccount';
import { createLink, endLink, linkFor, problemWords } from './api';
import type { Gathered } from './gather';
import { Preview } from './Preview';
import styles from './sharing.module.css';

const localDay = (at: number) => new Date(at).toLocaleDateString('en-CA');

/** Shows all of what would be shared, and makes the link only when the student says so. */
export function ShareDialog({ sourceId, gathered, options, never, onClose }: {
  sourceId: string;
  /** Null while it is being put together. */
  gathered: Gathered | null;
  options?: ReactNode;
  /** What is never part of a copy like this, in a sentence. */
  never: string;
  onClose: () => void;
}) {
  const db = useDb();
  const { date } = useDates();
  const { phase } = useAccount();
  const [making, setMaking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [made, setMade] = useState<Pick<Share, 'code' | 'expiresAt'> | null>(null);
  const before = useLive(async (d) => (await d.shares.list()).filter((s) => s.sourceId === sourceId && !s.endedAt && s.expiresAt > Date.now()).sort((a, b) => b.createdAt - a.createdAt), [sourceId]);
  const earlier = before?.[0];
  if (made) return <LinkDialog link={linkFor(made.code)} until={date(localDay(made.expiresAt))} onClose={onClose} />;

  const copy = gathered?.copy;
  const large = !!copy && sharedBytes(copy) > MAX_SHARE_BYTES;
  const left = gathered?.left;
  const missing = [
    left?.pictures && (left.pictures === 1 ? '1 picture' : `${left.pictures} pictures`),
    left?.links && `${left.links === 1 ? '1 link' : `${left.links} links`} to private places or to your other notes`,
  ].filter(Boolean).join(' and ');
  const make = async () => {
    if (!copy || making) return;
    setMaking(true);
    setProblem(null);
    const answer = await createLink(copy);
    if (!answer.ok) {
      setProblem(problemWords(answer.problem, answer.resetsAt));
      setMaking(false);
      return;
    }
    const { code, key, expiresAt } = answer;
    try {
      await db.shares.create({ kind: copy.kind, title: copy.title, sourceId, code, key, expiresAt });
      setMade({ code, expiresAt });
    } catch (error) {
      console.error(error);
      // Without its key, nobody could ever end it.
      await endLink(key);
      setProblem('The link could not be saved on this device, which may be full. So it was ended again.');
      setMaking(false);
    }
  };
  const signedIn = phase === 'signed-in';
  return (
    <Dialog
      open wide onClose={onClose} title="Share a copy"
      footer={<><Button onClick={onClose}>Cancel</Button>{phase === 'loading' ? null : signedIn
        ? <Button variant="primary" disabled={!copy || large || making} onClick={() => void make()}>{making ? 'Making the link' : 'Make the link'}</Button>
        : <Link to={paths.settings('account')} className={buttonClass({ variant: 'primary' })} onClick={onClose}>Sign in to share</Link>}</>}
    >
      <div className={styles.share}>
        <p>Anyone with the link can see this and add it to their own UniNote. They get it as it is now, and your later changes stay with you. The link ends by itself after 90 days, and you can end it sooner.</p>
        {!signedIn && phase !== 'loading' && <p className={styles.quiet}>You need to be signed in to make a link. Whoever opens it does not.</p>}
        {earlier && <Earlier share={earlier} />}
        {options}
        {!gathered ? <Progress label="Putting it together" hideLabel /> : !copy ? (
          <p className={styles.problem}><IconAlert />There is nothing here to share yet, or some part of it is too long.</p>
        ) : (
          <section aria-label="What they will see" className={styles.sheet}>
            <h3>What they will see</h3>
            {/* It scrolls, so it has to be reachable with the keyboard. */}
            {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
            <div className={styles.window} tabIndex={0} role="region" aria-label={copy.title}>
              {copy.kind !== 'paper' && <p className={styles.title}>{copy.title}</p>}
              <Preview copy={copy} />
            </div>
          </section>
        )}
        <p className={styles.quiet}>{missing && <><strong>Left out: {missing}.</strong> </>}{never}</p>
        <div role="alert">{(problem ?? (large && problemWords('too_large'))) && <p className={styles.problem}><IconAlert />{problem ?? problemWords('too_large')}</p>}</div>
      </div>
    </Dialog>
  );
}

function Earlier({ share }: { share: Share }) {
  const { date } = useDates();
  const copy = useCopyLink();
  return (
    <div className={styles.earlier}>
      <p>You made a link to this on {date(localDay(share.createdAt))}. It shows what it was like then.</p>
      <Button size="sm" icon={IconCopy} onClick={() => copy(linkFor(share.code))}>Copy that link</Button>
    </div>
  );
}

export function useCopyLink() {
  const toast = useToast();
  return (link: string) => void navigator.clipboard.writeText(link).then(() => toast({ text: 'Link copied' }), () => toast({ text: 'It could not be copied. Select the link and copy it yourself' }));
}

function LinkDialog({ link, until, onClose }: { link: string; until: string; onClose: () => void }) {
  const copy = useCopyLink();
  const field = useRef<HTMLDivElement>(null);
  // The dialog that was here had the focus, on a button that is gone.
  useEffect(() => field.current?.querySelector('input')?.select(), []);
  return (
    <Dialog
      open onClose={onClose} title="Your link is ready"
      footer={<>
        <Button onClick={onClose}>Done</Button>
        {'share' in navigator && !window.uninote && <Button icon={IconShare} onClick={() => void navigator.share({ url: link }).catch(() => undefined)}>Send</Button>}
        <Button variant="primary" icon={IconCopy} onClick={() => copy(link)}>Copy</Button>
      </>}
    >
      <div className={styles.share} ref={field}>
        <TextField label="Link" readOnly value={link} data-autofocus onFocus={(e) => e.target.select()} />
        <p>It works until {until}. To end it sooner, go to Settings, then Shared links.</p>
      </div>
    </Dialog>
  );
}
