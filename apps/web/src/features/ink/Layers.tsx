import { IconButton, IconHide, IconLock, IconShow, IconUnlock } from '@uninote/ui';
import { useDocument } from './document';
import styles from './ink.module.css';
import { Panel } from './Panel';
import type { BarSide } from './prefs';

export interface LayerState {
  active: 0 | 1;
  hidden: [boolean, boolean];
  locked: [boolean, boolean];
}
export const LAYER_NAMES = ['Notes', 'Extra'] as const;
const flip = (pair: [boolean, boolean], i: 0 | 1): [boolean, boolean] => (i ? [pair[0], !pair[1]] : [!pair[0], pair[1]]);

export function Layers({ value, onChange, side, onClose }: { value: LayerState; onChange: (v: LayerState) => void; side: BarSide; onClose: () => void }) {
  const doc = useDocument();
  return (
    <Panel title="Layers" side={side} onClose={onClose}>
      <p className={styles.hint}>Write answers or corrections on Extra, then hide them. New writing goes on the layer you pick.</p>
      <ul className={styles.layers}>
        {([1, 0] as const).map((i) => (
          <li key={i}>
            <label><input type="radio" name="layer" checked={value.active === i} onChange={() => onChange({ ...value, active: i })} />{LAYER_NAMES[i]}</label>
            <IconButton icon={value.hidden[i] ? IconHide : IconShow} label={`${value.hidden[i] ? 'Show' : 'Hide'} ${LAYER_NAMES[i]}`} onClick={() => onChange({ ...value, hidden: flip(value.hidden, i) })} />
            <IconButton icon={value.locked[i] ? IconLock : IconUnlock} label={`${value.locked[i] ? 'Unlock' : 'Lock'} ${LAYER_NAMES[i]}`} onClick={() => onChange({ ...value, locked: flip(value.locked, i) })} />
          </li>
        ))}
        <li><span>{doc ? 'The document, which never changes' : 'Paper'}</span></li>
      </ul>
    </Panel>
  );
}
