import { defineFeature } from '../../app/feature';

export default defineFeature({
  id: 'study',
  routes: [{ path: 'study', load: () => import('./StudyPage') }],
  paperTabs: [{ path: 'study', label: 'Study', order: 3, load: () => import('./StudyTab') }],
});
