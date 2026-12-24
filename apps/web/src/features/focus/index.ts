import { defineFeature } from '../../app/feature';

export default defineFeature({
  id: 'focus',
  routes: [{ path: 'focus', load: () => import('./FocusPage') }],
  background: () => import('./Background'),
  headerStatus: () => import('./HeaderStatus'),
});
