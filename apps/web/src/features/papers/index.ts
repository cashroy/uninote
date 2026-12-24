import { IconUpload } from '@uninote/ui';
import { defineFeature } from '../../app/feature';

export default defineFeature({
  id: 'papers',
  routes: [
    { path: 'papers', load: () => import('./PapersHome') },
    { path: 'papers/all', load: () => import('./AllPapers') },
    { path: 'papers/deleted', load: () => import('./DeletedPage') },
  ],
  paperTabs: [
    { path: '', label: 'Overview', order: 1, load: () => import('./OverviewTab') },
    { path: 'files', label: 'Files', order: 2, load: () => import('./FilesTab') },
  ],
  addActions: [{ id: 'file', label: 'File', icon: IconUpload, order: 4, load: () => import('./AddFile') }],
  ask: { files: () => import('./TakeFiles') },
  background: () => import('./Background'),
});
