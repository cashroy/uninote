import type { Board, Element, Stroke } from '@uninote/ink';
import type { Icon } from '@uninote/ui';

/** Something that can be done with a selection beyond moving and changing it. The editor lists them in the menu on it. */
export interface SelectionAction {
  id: string;
  label: string;
  icon: Icon;
  /** Whether it makes sense for this selection. */
  fits: (selection: Selected) => boolean;
  run: (selection: Selected) => void;
}

export interface Selected {
  pageId: string;
  elements: readonly Element[];
  board: Board;
}
/** Handwriting in it, without highlighter. */
export const writingIn = ({ elements }: Selected): Stroke[] => elements.filter((e): e is Stroke => e.kind === 'stroke' && e.style.tool !== 'highlighter');
