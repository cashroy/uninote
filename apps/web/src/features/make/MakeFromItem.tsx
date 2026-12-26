import type { Item } from '@uninote/core';
import { MakeDialog } from './MakeDialog';

export default function MakeFromItem({ item, onClose }: { item: Item; onClose: () => void }) {
  return <MakeDialog paperId={item.paperId} items={[item]} onClose={onClose} />;
}
