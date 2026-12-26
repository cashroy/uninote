import { Dialog, SegmentedControl } from '@uninote/ui';
import type { ReactNode } from 'react';
import styles from './ink.module.css';
import { type BarSide, usePrefs } from './prefs';

function Switch({ label, hint, on, onChange }: { label: string; hint: ReactNode; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className={styles.switch}>
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}<small>{hint}</small></span>
    </label>
  );
}

export function WritingSettings({ onClose }: { onClose: () => void }) {
  const [p, set] = usePrefs();
  const ipad = navigator.maxTouchPoints > 1 && /Mac|iPad/.test(navigator.userAgent);
  return (
    <Dialog open onClose={onClose} title="Writing settings">
      <div className={styles.form}>
        <div className={styles.setting}><strong>Toolbar</strong>
          <SegmentedControl<BarSide> label="Toolbar" wide value={p.bar} onChange={(bar) => set({ bar })} options={[{ value: 'top', label: 'Top' }, { value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }, { value: 'bottom', label: 'Bottom' }]} />
        </div>
        <Switch label="Draw with a finger" hint="Off, one finger moves the page and only a pencil or mouse writes. Two fingers always move and zoom." on={p.fingerDraws} onChange={(fingerDraws) => set({ fingerDraws })} />
        <Switch label="Left-handed" hint="Puts buttons where your writing hand will not cover them." on={p.leftHanded} onChange={(leftHanded) => set({ leftHanded })} />
        <Switch label="Hold for a clean shape" hint="Draw a line, arrow, circle, box or triangle and hold still at the end. Holding after circling some writing picks it up." on={p.hold} onChange={(hold) => set({ hold })} />
        <Switch label="Scribble to erase" hint="Scribble back and forth over writing to take it away." on={p.scratch} onChange={(scratch) => set({ scratch })} />
        <Switch label="Draw ahead of the pencil" hint="Guesses the next moment of each stroke so ink looks closer to the tip. Try it, and turn it off if lines wobble." on={p.ahead} onChange={(ahead) => set({ ahead })} />
        {ipad && (
          <p className={styles.beta}>
            <strong>Missing quick strokes?</strong> Apple's Scribble can take them. Open the iPad's Settings, then Apple Pencil, and turn off Scribble.
          </p>
        )}
      </div>
    </Dialog>
  );
}
