import { defineFeature } from '../../app/feature';

export default defineFeature({
  id: 'search',
  ask: { find: async (...args) => (await import('./find')).find(...args) },
  background: () => import('./Background'),
});
