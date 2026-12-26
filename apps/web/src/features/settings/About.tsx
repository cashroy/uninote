import { Button, Dialog, Progress } from '@uninote/ui';
import { useEffect, useState } from 'react';
import styles from './settings.module.css';

export default function About() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <dl className={styles.facts}>
        <div><dt>Version</dt><dd>{window.uninote?.version ?? __APP_VERSION__}</dd></div>
        <div><dt>Your data</dt><dd><Page path="privacy">Privacy</Page></dd></div>
        <div><dt>The rules</dt><dd><Page path="terms">Terms</Page></dd></div>
        <div><dt>Font</dt><dd>LT Superior by LyonsType, SIL Open Font License</dd></div>
        <div><dt>Icons</dt><dd>Lucide, ISC licence</dd></div>
      </dl>
      <div className={styles.after}><Button onClick={() => setOpen(true)}>All licences</Button></div>
      {open && <Licences onClose={() => setOpen(false)} />}
    </>
  );
}

/** A page of the website, which the desktop app opens in the student's browser. */
const Page = ({ path, children }: { path: string; children: string }) =>
  <a href={`${window.uninote ? 'https://uninote.cashroy.uk' : ''}/${path}/`} target="_blank" rel="noopener noreferrer">{children}</a>;

/** Made by tools/notices.mjs with every build, so a development run has none. */
function Licences({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    const none = 'The licences could not be opened. If you are offline, try again later.';
    void fetch(`${import.meta.env.BASE_URL}licences.txt`)
      .then(async (r) => (r.ok && r.headers.get('content-type')?.startsWith('text/plain') ? r.text() : none), () => none)
      .then(setText);
  }, []);
  return (
    <Dialog open onClose={onClose} title="Licences" footer={<Button onClick={onClose}>Close</Button>}>
      {text === null ? <Progress label="Opening" hideLabel /> : (
        // It scrolls, so it has to be reachable with the keyboard.
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        <pre className={styles.licences} tabIndex={0} aria-label="Licences">{text}</pre>
      )}
    </Dialog>
  );
}
