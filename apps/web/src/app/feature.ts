import type { Item, Paper } from '@uninote/core';
import type { Icon } from '@uninote/ui';
import type { ComponentType } from 'react';
import type { PageOverlayProps } from '../features/viewer/overlay';

/**
 * How a feature joins the app. Each folder in `src/features` exports one of these from its
 * `index.ts`, and `features.ts` lists them all. A milestone fills in its own folder and never
 * needs to touch the shell or another feature.
 *
 * `index.ts` is part of the first download, so keep it to this description. Screens go in their own
 * files behind `load`.
 */
export interface Feature {
  id: string;
  /** Pages. Paths are relative to `/app/`. */
  routes?: FeatureRoute[];
  /** Tabs inside a paper, at `/papers/:paperId/<path>`. */
  paperTabs?: PaperTab[];
  /** Entries in the + menu. Without `load` it shows as not built yet. */
  addActions?: AddAction[];
  /** Entries in the menu on each item in a paper. */
  itemActions?: ItemAction[];
  /** Entries in the menu of a paper. */
  paperActions?: PaperAction[];
  /** Kinds of item with a screen of their own, in place of the document viewer. */
  itemViews?: ItemView[];
  /** Sections on the settings page. */
  settings?: SettingsSection[];
  /** What the Ask bar can do. */
  ask?: AskProvider;
  /** Drawn on top of the pages of a PDF or slide show. See `features/viewer/overlay.ts`. */
  pageOverlays?: PageOverlay[];
  /** A short section on the home screen. Render nothing when there is nothing to say. */
  today?: Load<object>;
  /** Mounted once while the app is open, with nothing visible. For sync, reminders and the like. */
  background?: Load<object>;
  /** Small status control in the header, such as sync state. Render nothing when there is nothing to say. */
  headerStatus?: Load<object>;
}

export type Load<Props> = () => Promise<{ default: ComponentType<Props> }>;

export interface FeatureRoute {
  path: string;
  load: Load<object>;
  /** Fills the window without the header, tabs or Ask bar. The page must offer its own way back. */
  fullWindow?: boolean;
}

export interface PaperTab {
  /** Empty for the first tab. */
  path: string;
  label: string;
  order: number;
  /** Use `usePaper()` from `features/papers` to get the paper. */
  load: Load<object>;
}

export interface AddAction {
  id: string;
  label: string;
  icon: Icon;
  order: number;
  load?: Load<AddActionProps>;
  /** Also a button at the top of each paper, for things started from there every week. */
  inPaper?: boolean;
}

export interface AddActionProps {
  /** The paper that was open, if any. Preselect it, and let the student change it. */
  paperId: string | null;
  /** Call when finished or cancelled. The component is then removed. */
  onClose: () => void;
}

export interface ItemAction {
  id: string;
  label: string;
  icon?: Icon;
  order: number;
  appliesTo?: (item: Item) => boolean;
  load: Load<{ item: Item; onClose: () => void }>;
}

export interface PaperAction {
  id: string;
  label: string;
  icon?: Icon;
  load: Load<{ paper: Paper; onClose: () => void }>;
}

export interface ItemView {
  appliesTo: (item: Item) => boolean;
  /** Fills the window, so it needs its own way back. */
  load: Load<{ item: Item }>;
  /** The same thing in part of the window, next to something else. Whatever is around it closes it. */
  beside?: Load<{ item: Item }>;
}

export interface SettingsSection {
  id: string;
  title: string;
  order: number;
  /** For sections that only make sense in some places. */
  shown?: () => boolean;
  load: Load<object>;
}

export interface PageOverlay {
  appliesTo?: (item: Item) => boolean;
  load: Load<PageOverlayProps>;
}

export interface AskContext {
  paperId: string | null;
}

export interface AskResult {
  id: string;
  title: string;
  detail?: string;
  icon?: Icon;
  /** The words that were found, in a second line. `marks` are the parts of `text` to pick out. */
  snippet?: { text: string; marks: [start: number, end: number][] };
  /** Paper colour, shown as a dot when there is no icon. */
  colour?: string;
  /** In-app path to open. */
  to: string;
}

export interface AskProvider {
  /** Results as the student types. Called often, so keep it quick, and stop when `signal` aborts. */
  find?: (query: string, context: AskContext, signal: AbortSignal) => Promise<AskResult[]>;
  /** Shows the answer to a question, with its sources. Only one feature provides this. */
  answer?: Load<{ question: string; context: AskContext; onClose: () => void }>;
  /** Takes files dropped anywhere on the window, or picked in the Ask bar. Only one feature provides this. */
  files?: Load<{ files: File[]; context: AskContext; onClose: () => void }>;
}

export const defineFeature = (feature: Feature): Feature => feature;
