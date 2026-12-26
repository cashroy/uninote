import type { Item } from '@uninote/core';
import { Button, Dialog, TextField, useToast } from '@uninote/ui';
import { useState } from 'react';
import { useDb } from '../../data';
import { renameItem } from './items';

export function RenameDialog({ item, onClose }: { item: Item; onClose: () => void }) {
  const db = useDb();
  const toast = useToast();
  const [title, setTitle] = useState(item.title);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    const next = title.trim();
    if (!next) {
      setError('Give it a name.');
      return;
    }
    onClose();
    if (next === item.title) return;
    const undo = await renameItem(db, item, next);
    toast({ text: `Renamed to ${next}`, undo });
  };
  return (
    <Dialog
      open onClose={onClose} title="Rename" onSubmit={() => void save()}
      footer={<><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary">Rename</Button></>}
    >
      <TextField
        label="Name" value={title} onChange={(e) => setTitle(e.target.value)} error={error} data-autofocus maxLength={200} autoComplete="off"
        onFocus={(e) => e.target.select()}
      />
    </Dialog>
  );
}
