import { writeSettings } from '@uninote/core';
import { Select } from '@uninote/ui';
import { useDb, useLibrary } from '../../data';

const COUNTS = [0, 5, 10, 15, 20, 30, 50, 100];

export default function StudySettings() {
  const db = useDb();
  const { settings } = useLibrary();
  const now = settings.newCardsPerDay;
  return (
    <Select
      label="New cards a day" value={String(now)} onChange={(n) => void writeSettings(db, { newCardsPerDay: Number(n) })}
      options={[...new Set([...COUNTS, now])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: n ? `Up to ${n}` : 'None, only ones you have seen' }))}
      hint="Over all your cards. Each new one comes back several times in its first weeks, so a small number adds up."
    />
  );
}
