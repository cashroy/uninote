import { IconPapers, ListRow, Sheet } from '@uninote/ui';
import { useWords } from '../data';
import type { AddAction } from './feature';
import { ADD_ACTIONS } from './features';

/** The + menu. Features add entries through `addActions`. */
export function AddSheet({ open, onClose, onPick, onAddPaper }: {
  open: boolean;
  onClose: () => void;
  onPick: (action: AddAction) => void;
  onAddPaper: () => void;
}) {
  const { one } = useWords();
  return (
    <Sheet open={open} onClose={onClose} title="Add">
      <ul style={{ margin: '0 -12px' }}>
        {ADD_ACTIONS.map((action) => (
          <li key={action.id} style={action.load ? undefined : { color: 'var(--ink-2)' }}>
            <ListRow
              icon={action.icon} title={action.label}
              {...(action.load ? { onClick: () => onPick(action) } : { trail: 'Not built yet' })}
            />
          </li>
        ))}
        <li><ListRow icon={IconPapers} title={`New ${one}`} onClick={onAddPaper} /></li>
      </ul>
    </Sheet>
  );
}
