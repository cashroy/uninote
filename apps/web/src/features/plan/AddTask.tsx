import { Dialog } from '@uninote/ui';
import type { AddActionProps } from '../../app/feature';
import { QuickAddForm } from './QuickAddForm';

/** From the + menu. */
export default function AddTask({ paperId, onClose }: AddActionProps) {
  return (
    <Dialog open onClose={onClose} title="New task">
      <QuickAddForm paperId={paperId} focusFirst primary onAdded={onClose} />
    </Dialog>
  );
}
