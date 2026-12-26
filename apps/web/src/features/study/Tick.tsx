import { cx } from '@uninote/ui';
import type { ReactNode } from 'react';
import styles from './study.module.css';
import { usePending } from './usePending';

export function Tick({ checked, onChange, strike, children }: { checked: boolean; onChange: (on: boolean) => void; strike?: boolean; children: ReactNode }) {
  const [shown, change] = usePending(checked, onChange);
  return (
    <label className={cx(styles.tick, strike && shown && styles.tickDone)}>
      <input type="checkbox" checked={shown} onChange={(e) => change(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}
