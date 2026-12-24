import { IconNote } from '@uninote/ui';
import { defineFeature } from '../../app/feature';

export default defineFeature({
  id: 'notes',
  addActions: [{ id: 'note', label: 'Note', icon: IconNote, order: 3 }],
});
