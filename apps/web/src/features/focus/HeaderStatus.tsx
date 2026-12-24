import { IconPause, IconTime } from '@uninote/ui';
import { Link, useLocation } from 'react-router';
import { paths } from '../../app/paths';
import styles from './focus.module.css';
import { clockFace, left } from './timer';
import { useFocus } from './useFocus';

/** The time left, in the header of every other screen. */
export default function HeaderStatus() {
  const { timer, now } = useFocus();
  const { pathname } = useLocation();
  if (!timer || pathname === paths.focus) return null;
  const Icon = timer.pausedAt ? IconPause : IconTime;
  return (
    <Link to={paths.focus} className={styles.status} aria-label={`${timer.kind === 'focus' ? 'Focus' : 'Break'} timer${timer.pausedAt ? ', paused' : ''}`}>
      <Icon /><span aria-hidden>{clockFace(left(timer, now))}</span>
    </Link>
  );
}
