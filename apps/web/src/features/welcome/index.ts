import { defineFeature } from '../../app/feature';

export default defineFeature({
  id: 'welcome',
  routes: [{ path: 'welcome', load: () => import('./WelcomePage'), fullWindow: true }],
});
