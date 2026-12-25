import { IconLayers } from '@uninote/ui';
import { defineFeature } from '../../app/feature';

export default defineFeature({
  id: 'study',
  routes: [
    { path: 'study', load: () => import('./StudyPage') },
    { path: 'study/test/:taskId', load: () => import('./TestPage') },
    { path: 'study/cards', fullWindow: true, load: () => import('./ReviewPage') },
    { path: 'study/questions/:attemptId', fullWindow: true, load: () => import('./AttemptPage') },
  ],
  paperTabs: [{ path: 'study', label: 'Study', order: 3, load: () => import('./StudyTab') }],
  addActions: [{ id: 'cards', label: 'Flashcards', icon: IconLayers, order: 3.8, load: () => import('./NewDeck') }],
  itemViews: [
    { appliesTo: (item) => item.type === 'deck', load: () => import('./DeckView') },
    { appliesTo: (item) => item.type === 'quiz', load: () => import('./QuizView') },
  ],
  settings: [{ id: 'study', title: 'Study', order: 35, load: () => import('./StudySettings') }],
  today: () => import('./TodaySection'),
});
