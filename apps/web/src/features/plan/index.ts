import { IconTask } from '@uninote/ui';
import { defineFeature } from '../../app/feature';

export default defineFeature({
  id: 'plan',
  routes: [{ path: 'plan', load: () => import('./PlanPage') }],
  addActions: [{ id: 'task', label: 'Task', icon: IconTask, order: 5, load: () => import('./AddTask') }],
  settings: [
    { id: 'breaks', title: 'Breaks', order: 31, load: () => import('./BreakSettings') },
    { id: 'calendar', title: 'Moodle and calendars', order: 35, load: () => import('./CalendarSettings') },
  ],
  ask: { find: async (...args) => (await import('./find')).find(...args) },
  background: () => import('./Background'),
});
