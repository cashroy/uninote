import { IconHandwriting } from '@uninote/ui';
import { defineFeature } from '../../app/feature';

export default defineFeature({
  id: 'ink',
  addActions: [{ id: 'handwriting', label: 'Handwriting', icon: IconHandwriting, order: 3.5, inPaper: true, load: () => import('./NewNotebook') }],
  background: () => import('./Background'),
  // Shows what was written on a document while it is being read.
  pageOverlays: [{ appliesTo: (item) => !!item.fileId, load: () => import('./DocumentInk') }],
  itemViews: [{ appliesTo: (item) => item.type === 'notebook', load: () => import('./NotebookPage'), beside: () => import('./NotebookBeside') }],
});
