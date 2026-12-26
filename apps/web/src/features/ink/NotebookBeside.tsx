import type { Item } from '@uninote/core';
import { DEFAULT_OPTIONS, type HandOptions } from '@uninote/ink';
import { IconButton, IconEdit, IconEraser, IconRedo, IconUndo } from '@uninote/ui';
import { useMemo, useState } from 'react';
import styles from './ink.module.css';
import { useStoredPrefs } from './prefs';
import { BoardStore, useBoard } from './store';
import { Surface } from './Surface';
import { useNotebook } from './useNotebook';

/** Handwriting next to something else, with only the tools a small space needs. */
export default function NotebookBeside({ item }: { item: Item }) {
  const found = useNotebook(item);
  const [prefs] = useStoredPrefs();
  const [store] = useState(() => new BoardStore());
  const [tool, setTool] = useState<'pen' | 'erase'>('pen');
  const [saved, setSaved] = useState(true);
  const canUndo = useBoard(store, (b) => b.canUndo, false);
  const canRedo = useBoard(store, (b) => b.canRedo, false);
  const hand = useMemo((): HandOptions => ({
    ...DEFAULT_OPTIONS, ...(prefs ? { hold: prefs.hold, scratch: prefs.scratch, ahead: prefs.ahead } : {}),
    tool: tool === 'erase' ? { kind: 'erase', mode: 'stroke', size: 22 } : { kind: 'write', style: prefs?.pens[0] ?? { tool: 'pen', colour: '#0b0b0b', width: 1.4 } },
  }), [prefs, tool]);
  if (!found || !prefs) return null;
  return (
    <div className={styles.small}>
      <Surface notebook={found.notebook} pages={found.pages} hand={hand} fingerDraws={prefs.fingerDraws} store={store} onSaved={setSaved} events={{}} />
      <div role="toolbar" aria-label="Writing beside" className={styles.smallBar}>
        <IconButton icon={IconEdit} label="Pen" aria-pressed={tool === 'pen'} onClick={() => setTool('pen')} />
        <IconButton icon={IconEraser} label="Eraser" aria-pressed={tool === 'erase'} onClick={() => setTool('erase')} />
        <IconButton icon={IconUndo} label="Undo" disabled={!canUndo} onClick={() => store.board?.undo()} />
        <IconButton icon={IconRedo} label="Redo" disabled={!canRedo} onClick={() => store.board?.redo()} />
        {!saved && <span role="status">Not saved yet</span>}
      </div>
    </div>
  );
}
