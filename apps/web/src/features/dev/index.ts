import { defineFeature } from '../../app/feature';

export default defineFeature({
  id: 'dev',
  // The check has to be here, around the import, for the build to leave the gallery out.
  routes: import.meta.env.DEV ? [{ path: 'dev/ui', load: () => import('./Gallery') }] : [],
});
