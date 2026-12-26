import type { Item } from '@uninote/core';
import { Button, Dialog, ListRow, TextField } from '@uninote/ui';
import { useState } from 'react';
import { useLibrary, useLive } from '../../data';
import { itemIcon, placeLabel } from '../papers/kinds';
import { matchTitle, wordsOf } from '../search/words';
import { inAppPath } from './pictures';

const web = (text: string): string | null => {
  const t = text.trim();
  if (/^(https?:\/\/|mailto:)\S+$/i.test(t)) return t;
  return /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(t) ? `https://${t}` : null;
};

/** One box for both kinds of link: paste an address, or type to find a note or file. */
export function LinkDialog({ paperId, href, onUrl, onItem, onRemove, onClose }: {
  paperId: string | null;
  href: string;
  onUrl: (href: string) => void;
  onItem: (item: Item) => void;
  onRemove?: () => void;
  onClose: () => void;
}) {
  const { papers } = useLibrary();
  const items = useLive((db) => db.items.list(), []);
  const [text, setText] = useState(inAppPath(href) ? '' : href);
  const url = web(text);
  const typed = wordsOf(text);
  const found = url
    ? []
    : (items ?? [])
        .map((item) => ({ item, score: typed.length ? matchTitle(typed, item.title) : 1 }))
        .filter(({ item, score }) => score > 0 && papers.some((p) => p.id === item.paperId))
        .sort((a, b) => b.score - a.score || Number(b.item.paperId === paperId) - Number(a.item.paperId === paperId) || Number(b.item.type === 'note') - Number(a.item.type === 'note') || b.item.createdAt - a.item.createdAt)
        .slice(0, 6);
  const submit = () => {
    if (url) onUrl(url);
    else if (typed.length && found[0]) onItem(found[0].item);
  };
  return (
    <Dialog
      open onClose={onClose} title="Link" onSubmit={submit}
      footer={<>{onRemove && <Button onClick={onRemove}>Remove link</Button>}<Button type="submit" variant="primary" disabled={!url && !(typed.length && found.length)}>Link</Button></>}
    >
      <TextField label="Address, or the name of a note or file" value={text} onChange={(e) => setText(e.target.value)} data-autofocus autoComplete="off" autoCapitalize="off" />
      <ul style={{ margin: '12px -12px 0', minHeight: 120 }}>
        {found.map(({ item }) => (
          <li key={item.id}>
            <ListRow icon={itemIcon(item)} title={item.title} detail={`${papers.find((p) => p.id === item.paperId)!.name} · ${placeLabel(item)}`} onClick={() => onItem(item)} />
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
