import { IconUpload } from '@uninote/ui';
import { NotBuilt } from '../../app/NotBuilt';

export default function FilesTab() {
  return (
    <NotBuilt icon={IconUpload} title="Files">
      Every document in this paper will be here, with a way to add more.
    </NotBuilt>
  );
}
