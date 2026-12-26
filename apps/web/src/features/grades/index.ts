import { defineFeature } from '../../app/feature';

export default defineFeature({
  id: 'grades',
  paperTabs: [{ path: 'grades', label: 'Grades', order: 4, load: () => import('./GradesTab') }],
});
