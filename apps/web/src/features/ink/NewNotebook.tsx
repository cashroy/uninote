import { currentTerm, localDate, termMoment } from '@uninote/core';
import { Button, Dialog, SegmentedControl, Select, TextField } from '@uninote/ui';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import type { AddActionProps } from '../../app/feature';
import { paths } from '../../app/paths';
import { keepStorage } from '../../app/storage';
import { useDb, useLibrary, useWords } from '../../data';
import styles from './ink.module.css';
import { createNotebook } from './notebooks';
import { PaperPicker } from './Paper';
import { type Prefs, useStoredPrefs } from './prefs';

const ANY = 'any';

export default function NewNotebook({ paperId, onClose }: AddActionProps) {
  const [prefs, setPrefs] = useStoredPrefs();
  return prefs ? <Form paperId={paperId} onClose={onClose} start={prefs.paper} onUsed={(paper) => setPrefs({ paper })} /> : null;
}

function Form({ paperId, onClose, start, onUsed }: AddActionProps & { start: Prefs['paper']; onUsed: (paper: Prefs['paper']) => void }) {
  const db = useDb();
  const navigate = useNavigate();
  const { papers, terms } = useLibrary();
  const { one, One } = useWords();
  const [paper, setPaper] = useState(paperId ?? papers[0]?.id ?? '');
  const term = terms.find((t) => t.id === papers.find((p) => p.id === paper)?.termId) ?? currentTerm(terms, localDate());
  const now = term ? termMoment(term, localDate()).week : null;
  const [week, setWeek] = useState<string>(String(now ?? ANY));
  const [title, setTitle] = useState('');
  const [look, setLook] = useState(start);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setWeek(String(now ?? ANY)), [now]);

  const make = async () => {
    if (busy) return;
    if (!paper) return setError(`Add a ${one} first, so this has somewhere to go.`);
    setBusy(true);
    try {
      const { layout, ...rest } = look;
      const id = await createNotebook(db, { paperId: paper, week: week === ANY ? null : Number(week), title, layout, ...rest });
      onUsed(look);
      void keepStorage();
      onClose();
      void navigate(paths.item({ id }));
    } catch (reason) {
      console.error(reason);
      setBusy(false);
      setError('It could not be saved. The device may be full. Free some space and try again.');
    }
  };
  const weeks = Array.from({ length: Math.max(16, now ?? 0) }, (_, i) => ({ value: String(i + 1), label: `Week ${i + 1}` }));
  return (
    <Dialog
      open wide onClose={onClose} title="New handwriting" onSubmit={() => void make()}
      footer={<><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={busy}>Start writing</Button></>}
    >
      <div className={styles.form}>
        <p className={styles.beta}><strong>Beta.</strong> This has not been tried on enough iPads yet. Your writing is saved as you go.</p>
        <TextField label="Title" placeholder="Handwriting" value={title} onChange={(e) => setTitle(e.target.value)} error={error} maxLength={120} autoComplete="off" />
        <div className={styles.pair}>
          <Select label={One} value={paper} onChange={setPaper} options={papers.map((p) => ({ value: p.id, label: p.name }))} />
          <Select label="Week" value={week} onChange={setWeek} options={[{ value: ANY, label: 'Any week' }, ...weeks]} />
        </div>
        <SegmentedControl
          label="Pages" value={look.layout} onChange={(layout) => setLook({ ...look, layout })}
          options={[{ value: 'pages', label: 'Separate pages' }, { value: 'endless', label: 'One endless page' }]}
        />
        <PaperPicker value={look} onChange={(v) => setLook({ ...look, ...v })} />
      </div>
    </Dialog>
  );
}
