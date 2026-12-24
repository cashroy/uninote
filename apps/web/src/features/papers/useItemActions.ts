import { useToast } from '@uninote/ui';
import { useDb, useLibrary } from '../../data';
import { deleteItems, moveItems, type MovePatch } from './items';
import { KIND_LABELS, weekLabel } from './kinds';

const many = (n: number) => (n === 1 ? '1 item' : `${n} items`);

/** Moving and deleting, each with a message that offers to undo it. */
export function useItemActions() {
  const db = useDb();
  const { papers } = useLibrary();
  const toast = useToast();
  return {
    async move(ids: readonly string[], patch: MovePatch) {
      if (!ids.length) return;
      const undo = await moveItems(db, ids, patch);
      const to = [
        patch.paperId && papers.find((p) => p.id === patch.paperId)?.name, patch.week !== undefined && weekLabel(patch.week).toLowerCase(),
      ].filter(Boolean).join(', ');
      toast({ text: to ? `${many(ids.length)} moved to ${to}` : `Type changed to ${KIND_LABELS[patch.kind!].toLowerCase()}`, undo });
    },
    async remove(ids: readonly string[], title?: string) {
      if (!ids.length) return;
      const undo = await deleteItems(db, ids);
      toast({ text: `${title ?? many(ids.length)} deleted`, undo });
    },
  };
}
