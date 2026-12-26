import { Button, useToast } from '@uninote/ui';
import { isApple, isInstalled, useInstall } from '../../app/install';
import { useAccount } from '../account/useAccount';
import styles from './settings.module.css';

export const APPLE_STEPS = (
  <ol className={styles.steps}>
    <li>Tap Share in your browser. In Safari it can be behind the button with three dots.</li>
    <li>Scroll down and tap Add to Home Screen.</li>
    <li>Tap Add, then open UniNote from the new icon.</li>
  </ol>
);

/** The app on the Home Screen has a library of its own, which starts empty. Nobody should find that out afterwards. */
export function AppleMove() {
  const signedIn = useAccount().phase === 'signed-in';
  return <p>{signedIn ? 'It starts empty. Sign in there with the same Google account and your notes come across.' : 'It starts empty and cannot see the notes you made here. To bring them across, sign in here first, then sign in there with the same Google account.'}</p>;
}

/** Putting UniNote on this device as an app, in whichever way this browser allows. */
export default function Install() {
  const install = useInstall();
  const toast = useToast();
  if (isInstalled()) return <p className={styles.hint}>You are using the installed app.</p>;
  if (install) {
    return (
      <div className={styles.row}>
        <p className={styles.hint}>UniNote then has its own icon and window. Your notes on this device stay as they are.</p>
        <Button onClick={() => void install().then((done) => done && toast({ text: 'UniNote is being installed' }))}>Install UniNote</Button>
      </div>
    );
  }
  if (isApple()) return <div className={styles.rows}>{APPLE_STEPS}<AppleMove /></div>;
  return <p className={styles.hint}>This browser is not offering to install UniNote now. If its menu has Install or Add to Home screen, that does the same. Chrome and Edge usually have it.</p>;
}
