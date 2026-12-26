import { type Theme, writeSettings } from '@uninote/core';
import { SegmentedControl } from '@uninote/ui';
import { useDb, useLibrary } from '../../data';
import styles from './settings.module.css';

const THEMES: { value: Theme; label: string }[] = [
  { value: 'auto', label: 'Automatic' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export default function Appearance() {
  const db = useDb();
  const { settings } = useLibrary();
  return (
    <div className={styles.row}>
      <div>
        <div className={styles.name}>Theme</div>
        <div className={styles.hint}>Automatic follows this device.</div>
      </div>
      <SegmentedControl label="Theme" options={THEMES} value={settings.theme} onChange={(theme) => void writeSettings(db, { theme })} />
    </div>
  );
}
