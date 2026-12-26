import type { Item } from '@uninote/core';
import { useEffect, useState } from 'react';
import { useLive } from '../../data';
import { OpenNote } from '../notes/OpenNote';
import type { SaveState } from '../notes/save';
import { plainText, splitText } from '../search/text/split';
import { PageArea } from './PageArea';
import type { Bar, Target } from './types';

/** A note on its own, filling the window. */
export default function NotePage({ item, target, bar, onState }: { item: Item; target: Target; bar: Bar; onState: (state: SaveState) => void }) {
  const [ready, setReady] = useState(false);
  const body = useLive(async (db) => (await db.notes.get(item.noteId!))?.body ?? '', [item.noteId]);
  useEffect(() => setReady(false), [item.id]);
  const partText = (page: number) => plainText(splitText(body ?? '')[page - 1] ?? '').split(/\s+/).slice(0, 8).join(' ');
  return (
    <PageArea unit="part" total={1} ready={ready && body !== undefined} target={target} bar={bar} partText={partText} zoomable={false}>
      <OpenNote noteId={item.noteId!} item={item} onReady={() => setReady(true)} onState={onState} />
    </PageArea>
  );
}
