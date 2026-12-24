import { IconNote, IconPin } from '@uninote/ui';
import { defineFeature } from '../../app/feature';

export default defineFeature({
  id: 'notes',
  addActions: [{ id: 'note', label: 'Note', icon: IconNote, order: 3, load: () => import('./NewNote') }],
  itemActions: [{ id: 'pin-note', label: 'Pin to a document', icon: IconPin, order: 1, appliesTo: (item) => item.type === 'note', load: () => import('./PinDialogs') }],
  background: () => import('./Background'),
});
