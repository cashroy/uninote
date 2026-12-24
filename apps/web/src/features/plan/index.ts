import { IconTask } from '@uninote/ui';
import { defineFeature } from '../../app/feature';

export default defineFeature({
  id: 'plan',
  routes: [{ path: 'plan', load: () => import('./PlanPage') }],
  addActions: [{ id: 'task', label: 'Task', icon: IconTask, order: 5 }],
});
