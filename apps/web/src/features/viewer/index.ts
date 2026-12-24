import { defineFeature } from '../../app/feature';

export default defineFeature({
  id: 'viewer',
  routes: [{ path: 'items/:itemId', load: () => import('./ItemPage'), fullWindow: true }],
});
