import { defineFeature } from '../../app/feature';

export default defineFeature({
  id: 'settings',
  routes: [{ path: 'settings', load: () => import('./SettingsPage') }],
  settings: [
    { id: 'appearance', title: 'Appearance', order: 10, load: () => import('./Appearance') },
    { id: 'wording', title: 'Words and dates', order: 20, load: () => import('./Wording') },
    { id: 'weeks', title: 'Weeks', order: 30, load: () => import('./Weeks') },
    { id: 'install', title: 'On this device', order: 75, shown: () => !window.uninote, load: () => import('./Install') },
    { id: 'storage', title: 'Storage', order: 80, load: () => import('./Storage') },
    { id: 'about', title: 'About', order: 90, load: () => import('./About') },
  ],
});
