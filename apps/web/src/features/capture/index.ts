import { IconScan } from '@uninote/ui';
import { defineFeature } from '../../app/feature';

export default defineFeature({
  id: 'capture',
  addActions: [{ id: 'scan', label: 'Scan a page', icon: IconScan, order: 1 }],
});
