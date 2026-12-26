import { addPaper, type Paper, PAPER_COLOURS, type PaperColour, suggestColour } from '@uninote/core';
import { Button, Dialog, PaperDot, TextField } from '@uninote/ui';
import { type CSSProperties, useId, useState } from 'react';
import { keepStorage } from '../../app/storage';
import { useDb, useLibrary, useWords } from '../../data';
import styles from './papers.module.css';

/** Adds a paper, or edits one when `paper` is given. */
export function PaperDialog({ open, ...rest }: {
  open: boolean;
  paper?: Paper;
  onClose: () => void;
  onSaved?: (paper: Paper) => void;
}) {
  // Mounted fresh each time, so that it always starts from the current values.
  return open ? <PaperForm {...rest} /> : null;
}

function PaperForm({ paper, onClose, onSaved }: { paper?: Paper; onClose: () => void; onSaved?: (paper: Paper) => void }) {
  const db = useDb();
  const { papers } = useLibrary();
  const { one } = useWords();
  const [name, setName] = useState(paper?.name ?? '');
  const [title, setTitle] = useState(paper?.title ?? '');
  const [colour, setColour] = useState<PaperColour>(paper?.colour ?? suggestColour(papers));
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (!name.trim()) {
      setError('Give it a name, such as a code or a title.');
      return;
    }
    const values = { name: name.trim(), title: title.trim(), colour };
    try {
      const saved = paper ? await db.papers.update(paper.id, values) : await db.write((tx) => addPaper(tx, values));
      if (!paper) void keepStorage();
      onClose();
      onSaved?.(saved);
    } catch (reason) {
      console.error(reason);
      setError('It could not be saved. The device may be full. Free some space and try again.');
    }
  };

  return (
    <Dialog
      open onClose={onClose} title={paper ? `Edit ${one}` : `New ${one}`} onSubmit={() => void save()}
      footer={<><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary">{paper ? 'Save' : `Add ${one}`}</Button></>}
    >
      <div className={styles.form}>
        <TextField label="Name or code" placeholder="COMPX101" value={name} onChange={(e) => setName(e.target.value)} error={error} data-autofocus maxLength={60} autoComplete="off" />
        <TextField label="Full title (optional)" placeholder="Introduction to Programming" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} autoComplete="off" />
        <ColourPicker value={colour} onChange={setColour} />
      </div>
    </Dialog>
  );
}

function ColourPicker({ value, onChange }: { value: PaperColour; onChange: (colour: PaperColour) => void }) {
  const name = useId();
  return (
    <fieldset className={styles.colours}>
      <legend>Colour</legend>
      <div>
        {PAPER_COLOURS.map((c) => (
          <label key={c} style={{ '--dot': `var(--paper-${c})` } as CSSProperties}>
            <input type="radio" name={name} checked={c === value} onChange={() => onChange(c)} aria-label={c[0]!.toUpperCase() + c.slice(1)} />
            <PaperDot colour={c} />
          </label>
        ))}
      </div>
    </fieldset>
  );
}
