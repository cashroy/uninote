import { Button, Card } from '@uninote/ui';
import { useEffect, useState } from 'react';
import { isAndroid, isInstalled, useInstall } from '../../app/install';
import { isUninstalledIos } from '../../app/storage';
import { useDb } from '../../data';
import { APPLE_STEPS, AppleMove } from '../settings/Install';
import styles from './today.module.css';

/**
 * Offered once on phones and tablets, and never again after it is closed: Settings has it too. Safari can delete a
 * website's data after about a week without a visit, and installed apps are spared.
 */
export function InstallHint() {
  const db = useDb();
  const install = useInstall();
  const [closed, setClosed] = useState(true);
  useEffect(() => void db.local.get<boolean>('today', 'installHintClosed').then((was) => setClosed(!!was)), [db]);
  const apple = isUninstalledIos();
  if (closed || isInstalled() || !(apple || (isAndroid() && install))) return null;
  const close = () => {
    setClosed(true);
    void db.local.set('today', 'installHintClosed', true);
  };
  return (
    <Card className={styles.install}>
      <h2>{apple ? 'Add UniNote to your Home Screen' : 'Install UniNote'}</h2>
      {apple ? (
        <>
          <p>Safari may clear your work if you do not open this page for a week. The app on your Home Screen does not have that problem.</p>
          {APPLE_STEPS}
          <AppleMove />
        </>
      ) : <p>It gets its own icon and opens in its own window. Your notes on this device stay as they are.</p>}
      <div>
        {!apple && <Button size="sm" variant="primary" onClick={() => void install!().then(close)}>Install</Button>}
        <Button size="sm" onClick={close}>{apple ? 'Got it' : 'Not now'}</Button>
      </div>
    </Card>
  );
}
