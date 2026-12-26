import { type GradeBand, writeSettings } from '@uninote/core';
import { Button, Dialog, IconAdd, IconButton, IconDelete, Select } from '@uninote/ui';
import { useState } from 'react';
import { useDb, useLibrary } from '../../data';
import styles from './grades.module.css';
import { scaleProblem, SCALES } from './sums';

type Row = { key: number; letter: string; min: string };
let keys = 0;
const rows = (bands: readonly GradeBand[]): Row[] => bands.map((b) => ({ key: keys++, letter: b.letter, min: String(b.min) }));

/** The student's own letter grades. One scale for every paper. */
export function ScaleDialog({ onClose }: { onClose: () => void }) {
  const db = useDb();
  const { settings: { gradeScale } } = useLibrary();
  const [list, setList] = useState(() => rows(gradeScale));
  const [preset, setPreset] = useState(gradeScale.length ? 'own' : 'none');
  const [error, setError] = useState<string | null>(null);
  const edit = (key: number, patch: Partial<Row>) => {
    setPreset('own');
    setError(null);
    setList(list.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };
  const save = async () => {
    const bands = list.filter((r) => r.letter.trim() || r.min.trim()).map((r) => ({ letter: r.letter.trim(), min: r.min.trim() ? Number(r.min.replace(',', '.')) : NaN }));
    const problem = scaleProblem(bands);
    if (problem) return setError(problem);
    await writeSettings(db, { gradeScale: bands.sort((a, b) => b.min - a.min) });
    onClose();
  };
  return (
    <Dialog open onClose={onClose} title="Letter grades" onSubmit={() => void save()} footer={<><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary">Save</Button></>}>
      <div className={styles.form}>
        <Select
          label="Start from" value={preset}
          options={[{ value: 'none', label: 'Percentages only' }, ...(preset === 'own' ? [{ value: 'own', label: 'Your own' }] : []), ...SCALES.map((s) => ({ value: s.id, label: s.label }))]}
          onChange={(id) => {
            if (id === 'own') return;
            setPreset(id);
            setError(null);
            setList(rows(SCALES.find((s) => s.id === id)?.bands ?? []));
          }}
          hint="Universities differ. Check these against yours and change what is wrong."
        />
        {list.length > 0 && (
          <div className={styles.bands} role="group" aria-label="Grades and the lowest mark for each">
            <div className={`${styles.band} ${styles.quiet} ${styles.small}`} aria-hidden><span>Grade</span><span>From (%)</span><span style={{ width: 36 }} /></div>
            {list.map((r, i) => (
              <div key={r.key} className={styles.band}>
                <input className="u-input" aria-label={`Grade ${i + 1}`} value={r.letter} maxLength={20} autoComplete="off" onChange={(e) => edit(r.key, { letter: e.target.value })} />
                <input className="u-input" aria-label={`Lowest mark for ${r.letter || `grade ${i + 1}`}`} inputMode="decimal" value={r.min} maxLength={6} autoComplete="off" onChange={(e) => edit(r.key, { min: e.target.value })} />
                <IconButton icon={IconDelete} label={`Remove ${r.letter || 'this grade'}`} onClick={() => (setPreset('own'), setList(list.filter((o) => o.key !== r.key)))} />
              </div>
            ))}
          </div>
        )}
        <div><Button icon={IconAdd} onClick={() => (setPreset('own'), setList([...list, { key: keys++, letter: '', min: '' }]))}>Add a grade</Button></div>
        {error && <p role="alert" className="u-field__error">{error}</p>}
      </div>
    </Dialog>
  );
}
