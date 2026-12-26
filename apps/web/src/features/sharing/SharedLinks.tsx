import type { Share } from '@uninote/core';
import { Button, Dialog, IconAlert, IconCopy, ListRow, useToast } from '@uninote/ui';
import { useState } from 'react';
import { useDates, useDb, useLive } from '../../data';
import { endLink, linkFor, problemWords } from './api';
import OpenShared from './OpenShared';
import { useCopyLink } from './ShareDialog';
import styles from './sharing.module.css';

const KINDS: Record<Share['kind'], string> = { note: 'Note', deck: 'Flashcards', paper: 'Setup' };
const localDay = (at: number) => new Date(at).toLocaleDateString('en-CA');

/** The links that still work, and how to end them. */
export default function SharedLinks() {
  const { date } = useDates();
  const copy = useCopyLink();
  const [ending, setEnding] = useState<Share | null>(null);
  const [opening, setOpening] = useState(false);
  const links = useLive(async (db) => (await db.shares.list()).filter((s) => !s.endedAt && s.expiresAt > Date.now()).sort((a, b) => b.createdAt - a.createdAt), []);
  if (!links) return null;
  return (
    <>
      {links.length === 0 && <p className={styles.quiet}>You have not shared anything. To share a copy of a note or flashcards, open its menu.</p>}
      <ul className={styles.links}>
        {links.map((s) => (
          <li key={s.id}>
            <ListRow
              title={s.title} detail={`${KINDS[s.kind]} · Until ${date(localDay(s.expiresAt))}`}
              trail={<>
                <Button size="sm" icon={IconCopy} aria-label={`Copy the link to ${s.title}`} onClick={() => copy(linkFor(s.code))}>Copy</Button>
                <Button size="sm" aria-label={`End the link to ${s.title}`} onClick={() => setEnding(s)}>End</Button>
              </>}
            />
          </li>
        ))}
      </ul>
      <div className={styles.open}><Button onClick={() => setOpening(true)}>Open a link you were sent</Button></div>
      {opening && <OpenShared paperId={null} onClose={() => setOpening(false)} />}
      {ending && <EndDialog share={ending} onClose={() => setEnding(null)} />}
    </>
  );
}

function EndDialog({ share, onClose }: { share: Share; onClose: () => void }) {
  const db = useDb();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const end = async () => {
    setBusy(true);
    const answer = await endLink(share.key);
    if (!answer.ok) {
      setProblem(`The link still works. ${problemWords(answer.problem)}`);
      setBusy(false);
      return;
    }
    // Neither is of use any more.
    await db.shares.update(share.id, { endedAt: Date.now(), code: '', key: '' });
    toast({ text: 'Link ended' });
    onClose();
  };
  return (
    <Dialog open onClose={onClose} title="End this link?" footer={<><Button onClick={onClose}>Keep it</Button><Button variant="primary" disabled={busy} onClick={() => void end()}>End the link</Button></>}>
      <div className={styles.share}>
        <p>Nobody can open {share.title} with it any more. That can take about a minute to reach everywhere, and cannot be undone. Copies that people have already added stay with them.</p>
        <div role="alert">{problem && <p className={styles.problem}><IconAlert />{problem}</p>}</div>
      </div>
    </Dialog>
  );
}
