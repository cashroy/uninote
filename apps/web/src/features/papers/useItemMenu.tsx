import type { Item } from '@uninote/core';
import { IconDelete, IconDownload, IconEdit, IconMoveTo, IconSelect, type MenuItem, useToast } from '@uninote/ui';
import { type ReactNode, useState } from 'react';
import type { ItemAction } from '../../app/feature';
import { ITEM_ACTIONS } from '../../app/features';
import { Loaded } from '../../app/lazy';
import { useDb, useFiles } from '../../data';
import { downloadItem } from '../viewer/download';
import { kindsFor } from './kinds';
import { MoveDialog } from './MoveDialog';
import { RenameDialog } from './RenameDialog';
import { useItemActions } from './useItemActions';

/** The menu for one item, the same wherever the item is shown. Put `dialogs` anywhere on the page. */
export function useItemMenu(item: Item, options: { onSelect?: () => void; onDeleted?: () => void } = {}) {
  const db = useDb();
  const files = useFiles();
  const toast = useToast();
  const { remove } = useItemActions();
  const [open, setOpen] = useState<'rename' | 'move' | ItemAction | null>(null);
  const close = () => setOpen(null);
  const actions = ITEM_ACTIONS.filter((a) => a.appliesTo?.(item) ?? true);
  const doDelete = () => void remove([item.id], item.title).then(options.onDeleted);
  const items: MenuItem[] = [
    ...actions.map((a) => ({ label: a.label, icon: a.icon, onSelect: () => setOpen(a) })),
    ...(actions.length ? (['line'] as const) : []),
    { label: 'Rename', icon: IconEdit, onSelect: () => setOpen('rename') },
    { label: kindsFor(item.type).length ? 'Move or change type' : 'Move', icon: IconMoveTo, onSelect: () => setOpen('move') },
    ...(options.onSelect ? [{ label: 'Select', icon: IconSelect, onSelect: options.onSelect }] : []),
    ...(item.fileId || item.noteId
      ? [{
          label: 'Download', icon: IconDownload,
          onSelect: () => void downloadItem(db, files, item).then((ok) => ok || toast({ text: 'This file is not on this device yet.' })),
        }]
      : []),
    'line',
    { label: 'Delete', icon: IconDelete, onSelect: doDelete },
  ];
  const dialogs: ReactNode = (
    <>
      {open === 'rename' && <RenameDialog item={item} onClose={close} />}
      {open === 'move' && <MoveDialog items={[item]} onClose={close} />}
      {open && typeof open === 'object' && <Loaded load={open.load} props={{ item, onClose: close }} />}
    </>
  );
  return { items, dialogs, rename: () => setOpen('rename'), remove: doDelete };
}
