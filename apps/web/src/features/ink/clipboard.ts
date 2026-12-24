import { type Element, type NewElement, without } from '@uninote/ink';

/** What was copied from a page, for this window. Works between notebooks. */
let kept: NewElement[] = [];
export const copyElements = (elements: readonly Element[]) => void (kept = elements.map(without));
export const copied = (): readonly NewElement[] => kept;
