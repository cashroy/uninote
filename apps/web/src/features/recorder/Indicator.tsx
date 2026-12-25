import { cx, IconAlert, IconButton, IconPause, IconRecord, IconStop } from '@uninote/ui';
import { Link } from 'react-router';
import { paths } from '../../app/paths';
import { clockText } from '../search/place';
import styles from './recorder.module.css';
import { useRecorder } from './useRecorder';

/** Says that a recording is going on, how long it is, and stops it. Words and a shape, not only a colour. */
export function Indicator({ floating }: { floating?: boolean }) {
  const { service, phase, session, seconds, unsaved } = useRecorder();
  if (!session || phase === 'idle' || phase === 'starting') return null;
  const trouble = phase === 'interrupted' || unsaved > 0;
  const Icon = trouble ? IconAlert : phase === 'paused' ? IconPause : IconRecord;
  const word = phase === 'interrupted' ? 'Stopped' : phase === 'paused' ? 'Paused' : phase === 'finishing' ? 'Saving' : unsaved ? 'Not saving' : 'Recording';
  return (
    <span className={cx(styles.indicator, floating && styles.floating)} role="group" aria-label="Recording">
      <Link to={paths.record}>
        <Icon />
        <span>{word}</span>
        <span className={styles.time}>{clockText(seconds)}</span>
        <span className="u-hidden">, open the recorder</span>
      </Link>
      {phase !== 'finishing' && <IconButton icon={IconStop} label="Stop and save the recording" onClick={() => void service.stop()} />}
    </span>
  );
}
