import { IconMake } from '@uninote/ui';
import { defineFeature } from '../../app/feature';

export default defineFeature({
  id: 'make',
  addActions: [{ id: 'make', label: 'Make', icon: IconMake, order: 3.7, inPaper: true, load: () => import('./MakeFromPaper') }],
  itemActions: [{ id: 'make', label: 'Make study material', icon: IconMake, order: 3, appliesTo: (item) => ['file', 'note', 'recording'].includes(item.type), load: () => import('./MakeFromItem') }],
  itemViews: [
    { appliesTo: (item) => item.type === 'deck', load: () => import('./DeckPage') },
    { appliesTo: (item) => item.type === 'quiz', load: () => import('./QuizPage') },
  ],
});
