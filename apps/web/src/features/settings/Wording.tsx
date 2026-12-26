import { type DateFormat, formatDate, PAPER_WORDS, type PaperWord, writeSettings } from '@uninote/core';
import { Select } from '@uninote/ui';
import { useDb, useLibrary } from '../../data';
import styles from './settings.module.css';

const WORDS = Object.entries(PAPER_WORDS).map(([value, { many }]) => ({
  value: value as PaperWord, label: many[0]!.toUpperCase() + many.slice(1),
}));

export default function Wording() {
  const db = useDb();
  const { settings, today } = useLibrary();
  const example = (format: DateFormat) => formatDate(today, { format }, { year: true });
  const formats: { value: DateFormat; label: string }[] = [
    { value: 'auto', label: `Same as this device (${example('auto')})` },
    { value: 'dmy', label: example('dmy') },
    { value: 'mdy', label: example('mdy') },
    { value: 'ymd', label: example('ymd') },
  ];
  return (
    <div className={styles.pair}>
      <Select label="What you call your classes" options={WORDS} value={settings.paperWord} onChange={(paperWord) => void writeSettings(db, { paperWord })} />
      <Select label="Dates" options={formats} value={settings.dateFormat} onChange={(dateFormat) => void writeSettings(db, { dateFormat })} />
    </div>
  );
}
