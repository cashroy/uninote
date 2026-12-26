import { defineFeature } from '../../app/feature';

/** What only the desktop app has. In a browser none of it is there. */
const here = !!globalThis.window?.uninote;

export default defineFeature({
  id: 'desktop',
  ...(here ? {
    routes: [
      { path: 'import', load: () => import('./v1/ImportPage'), fullWindow: true },
      { path: 'moodle', load: () => import('./moodle/MoodlePage') },
    ],
    settings: [{ id: 'computer', title: 'This computer', order: 78, load: () => import('./ComputerSettings') }],
    background: () => import('./Background'),
  } : {}),
});
