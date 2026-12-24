import { IconRecord } from '@uninote/ui';
import { defineFeature } from '../../app/feature';

export default defineFeature({
  id: 'recorder',
  routes: [{ path: 'record', load: () => import('./RecordPage'), fullWindow: true }],
  addActions: [{ id: 'record', label: 'Record a lecture', icon: IconRecord, order: 2, inPaper: true, load: () => import('./RecordAction') }],
  itemViews: [{ appliesTo: (item) => item.type === 'recording' && !!item.recordingId, load: () => import('./RecordingPage') }],
  settings: [{ id: 'recordings', title: 'Recordings and transcripts', order: 45, load: () => import('./RecordingSettings') }],
  background: () => import('./Background'),
  headerStatus: () => import('./HeaderStatus'),
});
