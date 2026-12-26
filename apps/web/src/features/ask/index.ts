import { IconAsk } from '@uninote/ui';
import { defineFeature } from '../../app/feature';

export default defineFeature({
  id: 'ask',
  routes: [
    { path: 'ask', load: () => import('./AskPage') },
    { path: 'ask/:askId', load: () => import('./AnswerPage') },
  ],
  ask: { answer: () => import('./TakeQuestion') },
  itemActions: [{ id: 'ask', label: 'Ask about this', icon: IconAsk, order: 2, appliesTo: (item) => ['file', 'note', 'recording'].includes(item.type), load: () => import('./AskAbout') }],
  settings: [{ id: 'ai', title: 'AI', order: 40, load: () => import('./AiSettings') }],
});
