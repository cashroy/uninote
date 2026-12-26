import type { PageColour, PageTemplate } from '@uninote/core';
import { PAGE_SIZES, renderRegion } from '@uninote/ink';
import { SegmentedControl } from '@uninote/ui';
import { useEffect, useId, useRef } from 'react';
import styles from './ink.module.css';
import type { PaperChoice } from './notebooks';

const TEMPLATES: [PageTemplate, string][] = [['ruled', 'Ruled'], ['blank', 'Blank'], ['grid', 'Grid'], ['dotted', 'Dotted'], ['cornell', 'Cornell'], ['maths', 'Maths']];

function Sheet({ template, colour, landscape }: PaperChoice) {
  const host = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const size = PAGE_SIZES[landscape ? 'landscape' : 'portrait'];
    const page = { template, colour, ...size };
    const [width, height] = [size.width * 0.5, size.width * 0.35];
    const scale = (96 / width) * Math.min(3, devicePixelRatio || 1);
    // The top corner, larger than life, because a whole page this small would be a grey smudge.
    const canvas = renderRegion([], page, { x: 0, y: template === 'cornell' ? size.height - 260 : 0, width, height }, scale);
    canvas.style.width = '100%';
    host.current!.replaceChildren(canvas);
  }, [template, colour, landscape]);
  return <span ref={host} className={styles.sheet} aria-hidden />;
}

/** Choose what a page looks like. */
export function PaperPicker({ value, onChange, direction = true }: { value: PaperChoice; onChange: (v: PaperChoice) => void; direction?: boolean }) {
  const name = useId();
  return (
    <>
      <fieldset className={styles.templates}>
        <legend>Page style</legend>
        {TEMPLATES.map(([id, label]) => (
          <label key={id}>
            <input type="radio" name={name} checked={value.template === id} onChange={() => onChange({ ...value, template: id })} />
            <Sheet {...value} template={id} />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      <div className={styles.row}>
        <SegmentedControl<PageColour>
          label="Page colour" value={value.colour} onChange={(colour) => onChange({ ...value, colour })}
          options={[{ value: 'white', label: 'White' }, { value: 'cream', label: 'Cream' }, { value: 'dark', label: 'Dark' }]}
        />
        {direction && (
          <SegmentedControl
            label="Direction" value={value.landscape ? 'wide' : 'tall'} onChange={(v) => onChange({ ...value, landscape: v === 'wide' })}
            options={[{ value: 'tall', label: 'Tall' }, { value: 'wide', label: 'Wide' }]}
          />
        )}
      </div>
    </>
  );
}
