import type { Item } from '@uninote/core';
import { IconAdd, IconButton, IconClose, IconMore, IconNext, IconNote, IconPin, Menu, type MenuItem, useToast } from '@uninote/ui';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { paths } from '../../app/paths';
import { useDb, useLive } from '../../data';
import { OpenNote } from '../notes/OpenNote';
import { PickNote } from '../notes/PinDialogs';
import { newNote, pinNote, type SaveState } from '../notes/save';
import styles from './viewer.module.css';

/** The notes pinned to a document, beside it. The first press starts one, and an empty one leaves no trace. */
export default function NotesBeside({ item, noteId, onNote, onClose }: { item: Item; noteId: string | null; onNote: (noteId: string | null) => void; onClose: () => void }) {
  const db = useDb();
  const navigate = useNavigate();
  const toast = useToast();
  const [picking, setPicking] = useState(false);
  const [state, setState] = useState<SaveState>('saved');
  const pinned = useLive(async (db) => {
    const notes = (await db.notes.list({ where: { itemId: item.id } })).filter((n) => !n.conflictOf);
    const own = await Promise.all(notes.map((n) => db.items.list({ where: { noteId: n.id } })));
    return own.flat().sort((a, b) => a.createdAt - b.createdAt);
  }, [item.id]);
  const shown = pinned?.find((i) => i.noteId === noteId) ?? pinned?.[0];

  const making = useRef(false);
  const add = async () => {
    if (making.current) return;
    making.current = true;
    try {
      const made = await db.items.get(await newNote(db, { paperId: item.paperId, week: item.week, pinnedTo: item.id }));
      onNote(made?.noteId ?? null);
    } finally {
      making.current = false;
    }
  };
  const start = useRef(add);
  start.current = add;
  const none = pinned?.length === 0;
  const started = useRef(false);
  useEffect(() => {
    if (!none || started.current) return;
    started.current = true;
    void start.current();
  }, [none]);

  const items: MenuItem[] = [
    ...(pinned ?? []).filter((i) => i !== shown).map((i) => ({ label: i.title, icon: IconNote, onSelect: () => onNote(i.noteId) })),
    ...((pinned?.length ?? 0) > 1 ? (['line'] as const) : []),
    { label: 'Open in the full window', icon: IconNext, disabled: !shown, onSelect: () => void navigate(paths.item(shown!)) },
    { label: 'Pin another note here', icon: IconPin, onSelect: () => setPicking(true) },
    {
      label: 'Unpin this note', icon: IconClose, disabled: !shown,
      onSelect: () => void pinNote(db, shown!.noteId!, null).then((undo) => {
        onClose();
        toast({ text: 'Note unpinned. It is still in Files.', undo });
      }),
    },
  ];
  return (
    <aside className={styles.side} aria-label="Notes">
      <header>
        <h2>{(pinned?.length ?? 0) > 1 ? `${pinned!.length} notes` : 'Note'}</h2>
        <span className={styles.saved} role="status">{state === 'saving' ? 'Saving' : ''}</span>
        <IconButton icon={IconAdd} label="New note here" onClick={() => void add()} />
        <Menu label="Notes" items={items}><IconButton icon={IconMore} label="More about notes" /></Menu>
        <IconButton icon={IconClose} label="Close note" onClick={onClose} />
      </header>
      <div>{shown && <OpenNote key={shown.id} noteId={shown.noteId!} item={shown} compact onState={setState} />}</div>
      {picking && (
        <PickNote
          paperId={item.paperId} not={(pinned ?? []).map((i) => i.id)} onClose={() => setPicking(false)}
          onPick={(note) => {
            setPicking(false);
            void pinNote(db, note.noteId!, item.id).then(() => onNote(note.noteId));
          }}
        />
      )}
    </aside>
  );
}
