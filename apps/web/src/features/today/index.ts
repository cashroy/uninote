import { defineFeature } from '../../app/feature';

export default defineFeature({
  id: 'today',
  routes: [{ path: '', load: () => import('./TodayPage') }],
});
