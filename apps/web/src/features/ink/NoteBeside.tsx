import type { Item } from '@uninote/core';
import { OpenNote } from '../notes/OpenNote';

/** A typed note next to handwriting. It can be written in there too. */
export default function NoteBeside({ item }: { item: Item }) {
  return <div data-typed><OpenNote noteId={item.noteId!} item={item} compact /></div>;
}
