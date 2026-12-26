import type { Item } from '@uninote/core';
import { useLive } from '../../data';
import { gatherItem } from './gather';
import { ShareDialog } from './ShareDialog';

export default function ShareItem({ item, onClose }: { item: Item; onClose: () => void }) {
  const gathered = useLive((db) => gatherItem(db, item), [item]);
  return (
    <ShareDialog
      sourceId={item.id} gathered={gathered ?? null} onClose={onClose}
      never={item.type === 'deck' ? 'Your answers and how well you know each card are never shared.' : 'Your name, files and marks are never added to a copy. If you wrote them in the text yourself, they are in it.'}
    />
  );
}
