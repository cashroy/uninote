import { useEffect, useState } from 'react';
import { Button } from '@uninote/ui';
import { isPersisted, keepStorage } from '../../app/storage';
import { useFiles } from '../../data';
import { useAccount } from '../account/useAccount';
import styles from './settings.module.css';

function size(bytes: number): string {
  if (bytes < 1e6) return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
  return bytes < 1e9 ? `${Math.round(bytes / 1e6)} MB` : `${(bytes / 1e9).toFixed(1)} GB`;
}

export default function Storage() {
  const files = useFiles();
  const synced = useAccount().phase === 'signed-in';
  const [used, setUsed] = useState<number>();
  const [kept, setKept] = useState<boolean>();
  const [refused, setRefused] = useState(false);
  useEffect(() => {
    void navigator.storage?.estimate?.().then((e) => setUsed(e.usage));
    void isPersisted().then(setKept);
  }, []);
  return (
    <>
      <dl className={styles.facts}>
        <div><dt>Where your work is</dt><dd>{synced ? 'On this device and in your Google Drive' : 'On this device only'}</dd></div>
        {used !== undefined && <div><dt>Space used</dt><dd>{size(used)}</dd></div>}
        <div><dt>Files are kept in</dt><dd>{files.kind === 'opfs' ? 'Private file storage' : 'The app database'}</dd></div>
        {kept !== undefined && !window.uninote && (
          <div><dt>Safe from automatic clearing</dt><dd>{kept ? 'Yes' : 'Not yet'}</dd></div>
        )}
      </dl>
      {kept === false && !window.uninote && (
        <div className={`${styles.row} ${styles.after}`}>
          <p className={styles.hint} role="status">
            {refused
              ? 'The browser said no for now. Installing UniNote as an app usually changes that.'
              : 'Browsers can clear data from sites you have not used for a while. You can ask this one not to.'}
          </p>
          <Button
            onClick={async () => {
              const ok = await keepStorage();
              setKept(ok);
              setRefused(!ok);
            }}
          >
            Keep my data
          </Button>
        </div>
      )}
    </>
  );
}
