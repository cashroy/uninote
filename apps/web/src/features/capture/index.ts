import { IconScan, IconTask } from '@uninote/ui';
import { defineFeature } from '../../app/feature';

export default defineFeature({
  id: 'capture',
  routes: [{ path: 'outline/:itemId', load: () => import('./OutlinePage') }],
  addActions: [{ id: 'scan', label: 'Scan a page', icon: IconScan, order: 1, inPaper: true, load: () => import('./Scan') }],
  itemActions: [{
    id: 'outline', label: 'Find assessments', icon: IconTask, order: 0, appliesTo: (item) => item.kind === 'outline' && (item.type === 'file' || item.type === 'note'), load: () => import('./OpenOutline'),
  }],
});
