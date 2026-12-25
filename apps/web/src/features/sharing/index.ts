import { IconLink, IconShare } from '@uninote/ui';
import { defineFeature } from '../../app/feature';

export default defineFeature({
  id: 'sharing',
  routes: [{ path: 'shared', fullWindow: true, load: () => import('./SharedPage') }],
  itemActions: [{ id: 'share', label: 'Share a copy', icon: IconShare, order: 6, appliesTo: (item) => item.type === 'note' || item.type === 'deck', load: () => import('./ShareItem') }],
  paperActions: [{ id: 'share-paper', label: 'Share the setup', icon: IconShare, load: () => import('./SharePaper') }],
  addActions: [{ id: 'open-shared', label: 'Something shared with you', icon: IconLink, order: 9, load: () => import('./OpenShared') }],
  settings: [{ id: 'sharing', title: 'Shared links', order: 70, load: () => import('./SharedLinks') }],
});
