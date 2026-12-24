import type { Item, ItemKind } from '@uninote/core';
import {
  type Icon, IconFile, IconHandwriting, IconLab, IconLink, IconNote, IconReading, IconRecording, IconSlides, IconTask,
} from '@uninote/ui';

export const KIND_LABELS: Record<ItemKind, string> = {
  slides: 'Slides',
  lecture: 'Lecture',
  lab: 'Lab',
  tutorial: 'Tutorial',
  assignment: 'Assignment',
  reading: 'Reading',
  'past-paper': 'Past paper',
  outline: 'Outline',
  note: 'Note',
  other: 'File',
};

const KIND_ICONS: Partial<Record<ItemKind, Icon>> = {
  slides: IconSlides, lab: IconLab, reading: IconReading, assignment: IconTask, note: IconNote,
};

export function itemIcon({ type, kind }: Pick<Item, 'type' | 'kind'>): Icon {
  if (type === 'recording') return IconRecording;
  if (type === 'link') return IconLink;
  if (type === 'note') return IconNote;
  if (type === 'notebook') return IconHandwriting;
  return KIND_ICONS[kind] ?? IconFile;
}

export function itemLabel({ type, kind }: Pick<Item, 'type' | 'kind'>): string {
  if (type === 'recording') return 'Recording';
  if (type === 'link') return 'Link';
  if (type === 'notebook') return 'Handwriting';
  return KIND_LABELS[kind];
}
