import type { Feature } from './feature';
import account from '../features/account';
import ask from '../features/ask';
import capture from '../features/capture';
import desktop from '../features/desktop';
import dev from '../features/dev';
import focus from '../features/focus';
import grades from '../features/grades';
import ink from '../features/ink';
import make from '../features/make';
import notes from '../features/notes';
import papers from '../features/papers';
import plan from '../features/plan';
import recorder from '../features/recorder';
import search from '../features/search';
import settings from '../features/settings';
import sharing from '../features/sharing';
import study from '../features/study';
import today from '../features/today';
import viewer from '../features/viewer';
import welcome from '../features/welcome';

/** Every feature. All milestones are already listed, so filling one in does not touch this file. */
export const FEATURES: readonly Feature[] = [
  account, ask, capture, desktop, dev, focus, grades, ink, make, notes, papers, plan, recorder, search, settings, sharing, study, today, viewer, welcome,
];

const byOrder = (a: { order: number }, b: { order: number }) => a.order - b.order;

export const ROUTES = FEATURES.flatMap((f) => f.routes ?? []);
export const PAPER_TABS = FEATURES.flatMap((f) => f.paperTabs ?? []).sort(byOrder);
export const ADD_ACTIONS = FEATURES.flatMap((f) => f.addActions ?? []).sort(byOrder);
export const ITEM_ACTIONS = FEATURES.flatMap((f) => f.itemActions ?? []).sort(byOrder);
export const PAPER_ACTIONS = FEATURES.flatMap((f) => f.paperActions ?? []);
export const ITEM_VIEWS = FEATURES.flatMap((f) => f.itemViews ?? []);
export const SETTINGS_SECTIONS = FEATURES.flatMap((f) => f.settings ?? []).sort(byOrder);
export const ASK_PROVIDERS = FEATURES.flatMap((f) => (f.ask ? [f.ask] : []));
export const PAGE_OVERLAYS = FEATURES.flatMap((f) => f.pageOverlays ?? []);
export const TODAY = FEATURES.flatMap((f) => (f.today ? [f.today] : []));
export const BACKGROUND = FEATURES.flatMap((f) => (f.background ? [f.background] : []));
export const HEADER_STATUS = FEATURES.flatMap((f) => (f.headerStatus ? [f.headerStatus] : []));
