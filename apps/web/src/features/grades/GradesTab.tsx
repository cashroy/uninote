import { IconTask } from '@uninote/ui';
import { NotBuilt } from '../../app/NotBuilt';

export default function GradesTab() {
  return (
    <NotBuilt icon={IconTask} title="Grades">
      This will show your marks, their weights and what you need on the rest.
    </NotBuilt>
  );
}
