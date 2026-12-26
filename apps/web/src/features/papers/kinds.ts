import type { Item, ItemKind } from '@uninote/core';
import {
  type Icon, IconChecklist, IconFile, IconHandwriting, IconLab, IconLayers, IconLink, IconNote, IconReading, IconRecording, IconSlides, IconTask,
} from '@uninote/ui';

export const KIND_LABELS: Record<ItemKind, string> = {
  slides: 'Slides',
  lecture: 'Lecture',
  lab: 'Lab',
  tutorial: 'Tutorial',
  workshop: 'Workshop',
  assignment: 'Assignment',
  reading: 'Reading',
  'past-paper': 'Past paper',
  outline: 'Outline',
  note: 'Note',
  other: 'File',
};
/** Types a student can give a file, in the order they are offered. */
export const FILE_KINDS = (Object.keys(KIND_LABELS) as ItemKind[]).filter((k) => k !== 'note');
export const KIND_OPTIONS = FILE_KINDS.map((value) => ({ value, label: KIND_LABELS[value] }));

/** What a recording or a note can be from. Without one, a recording is `other` and a note is `note`. */
const CLASS_KINDS: readonly ItemKind[] = ['lecture', 'tutorial', 'lab', 'workshop'];
const classLabel = (kind: ItemKind) => (CLASS_KINDS.includes(kind) ? KIND_LABELS[kind] : null);

/** The types an item can be given, in the order they are offered. None for what is always one thing, such as a link. */
export function kindsFor(type: Item['type']): readonly ItemKind[] {
  if (type === 'file') return FILE_KINDS;
  if (type === 'recording') return [...CLASS_KINDS, 'other'];
  if (type === 'note') return [...CLASS_KINDS, 'note'];
  return [];
}
/** The types that all of these can be given. */
export function kindOptions(items: readonly Pick<Item, 'type'>[]): { value: ItemKind; label: string }[] {
  const [first, ...rest] = [...new Set(items.map((i) => i.type))];
  if (!first) return [];
  const alone = !rest.length;
  return kindsFor(first).filter((k) => rest.every((t) => kindsFor(t).includes(k)))
    .map((value) => ({ value, label: alone && first !== 'file' ? itemLabel({ type: first, kind: value }) : KIND_LABELS[value] }));
}

export const ANY_WEEK = 'Any week';
export const weekLabel = (week: number | null) => (week === null ? ANY_WEEK : `Week ${week}`);
/** `Week 6 slides`, or `Outline` when it belongs to no week. */
export const placeLabel = (item: Pick<Item, 'type' | 'kind' | 'week'>) =>
  item.week === null ? itemLabel(item) : `${weekLabel(item.week)} ${itemLabel(item).toLowerCase()}`;

const KIND_ICONS: Partial<Record<ItemKind, Icon>> = {
  slides: IconSlides, lab: IconLab, reading: IconReading, assignment: IconTask, note: IconNote,
};

export function itemIcon({ type, kind }: Pick<Item, 'type' | 'kind'>): Icon {
  if (type === 'recording') return IconRecording;
  if (type === 'link') return IconLink;
  if (type === 'note') return IconNote;
  if (type === 'notebook') return IconHandwriting;
  if (type === 'deck') return IconLayers;
  if (type === 'quiz') return IconChecklist;
  return KIND_ICONS[kind] ?? IconFile;
}

export function itemLabel({ type, kind }: Pick<Item, 'type' | 'kind'>): string {
  if (type === 'recording') return classLabel(kind) ? `${classLabel(kind)} recording` : 'Recording';
  if (type === 'note') return classLabel(kind) ? `${classLabel(kind)} notes` : 'Note';
  if (type === 'link') return 'Link';
  if (type === 'notebook') return 'Handwriting';
  if (type === 'deck') return 'Flashcards';
  if (type === 'quiz') return 'Practice questions';
  // A newer version on another device may have kinds this one does not know.
  return KIND_LABELS[kind] ?? KIND_LABELS.other;
}
