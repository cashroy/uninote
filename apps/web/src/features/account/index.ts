import { defineFeature } from '../../app/feature';

export default defineFeature({
  id: 'account',
  settings: [{ id: 'account', title: 'Account and sync', order: 0, load: () => import('./AccountSettings') }],
  headerStatus: () => import('./HeaderStatus'),
  background: () => import('./Background'),
});
