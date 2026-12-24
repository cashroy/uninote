import { IconRecord } from '@uninote/ui';
import { defineFeature } from '../../app/feature';

export default defineFeature({
  id: 'recorder',
  addActions: [{ id: 'record', label: 'Record a lecture', icon: IconRecord, order: 2 }],
});
