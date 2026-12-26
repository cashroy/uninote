import type { Tool } from '@uninote/ink';
import { Button, SegmentedControl } from '@uninote/ui';
import { INKS, MARKERS, TAPES } from './colours';
import styles from './ink.module.css';
import { Panel, Slider, Swatches } from './Panel';
import { type BarSide, type Prefs, usePrefs } from './prefs';
import { type BoardStore, useBoard } from './store';
import type { ToolId } from './Toolbar';

/** Choices for the tool in use. Changing a pen changes that favourite. */
export function ToolOptions({ tool, side, store, onCards, onClose }: { tool: ToolId; side: BarSide; store: BoardStore; onCards: () => void; onClose: () => void }) {
  const [prefs, setPrefs] = usePrefs();
  const tapes = useBoard(store, (b) => b.tapes().length, 0);
  const shown = useBoard(store, (b) => b.revealed.size, 0);
  if (tool.startsWith('pen')) {
    const n = Number(tool.slice(3));
    const pen = prefs.pens[n]!;
    const set = (patch: Partial<typeof pen>) => setPrefs({ pens: prefs.pens.map((p, i) => (i === n ? { ...p, ...patch } : p)) as Prefs['pens'] });
    return (
      <Panel title={`Pen ${n + 1}`} side={side} onClose={onClose}>
        <SegmentedControl<Tool>
          label="Kind of pen" wide value={pen.tool} onChange={(kind) => set({ tool: kind })}
          options={[{ value: 'pen', label: 'Pen' }, { value: 'ballpoint', label: 'Ballpoint' }, { value: 'fountain', label: 'Fountain' }, { value: 'pencil', label: 'Pencil' }]}
        />
        <Swatches label="Colour" colours={INKS} value={pen.colour} onChange={(colour) => set({ colour })} />
        <Slider label="Width" min={0.4} max={8} step={0.2} unit=" pt" value={pen.width} onChange={(width) => set({ width })} />
      </Panel>
    );
  }
  switch (tool) {
    case 'marker':
      return (
        <Panel title="Highlighter" side={side} onClose={onClose}>
          <Swatches label="Colour" colours={MARKERS} value={prefs.marker.colour} onChange={(colour) => setPrefs({ marker: { ...prefs.marker, colour } })} />
          <Slider label="Width" min={6} max={36} step={1} unit=" pt" value={prefs.marker.width} onChange={(width) => setPrefs({ marker: { ...prefs.marker, width } })} />
        </Panel>
      );
    case 'erase':
      return (
        <Panel title="Eraser" side={side} onClose={onClose}>
          <SegmentedControl
            label="What it erases" wide value={prefs.eraser.mode} onChange={(mode) => setPrefs({ eraser: { ...prefs.eraser, mode } })}
            options={[{ value: 'stroke', label: 'Strokes' }, { value: 'touch', label: 'Parts' }, { value: 'highlighter', label: 'Highlighter' }]}
          />
          <p className={styles.hint}>
            {{ stroke: 'Takes away every stroke it touches.', touch: 'Takes away only what it passes over.', highlighter: 'Takes away highlighter and leaves the writing.' }[prefs.eraser.mode]}
          </p>
          <Slider label="Size" min={8} max={64} step={2} value={prefs.eraser.size} onChange={(size) => setPrefs({ eraser: { ...prefs.eraser, size } })} />
        </Panel>
      );
    case 'tape':
      return (
        <Panel title="Tape" side={side} onClose={onClose}>
          <p className={styles.hint}>Draw a strip over something to hide it. Tap the strip to see underneath, and again to cover it.</p>
          <Swatches label="Colour" colours={TAPES} value={prefs.tape.colour} onChange={(colour) => setPrefs({ tape: { ...prefs.tape, colour } })} />
          <Slider label="Width" min={10} max={60} step={2} unit=" pt" value={prefs.tape.width} onChange={(width) => setPrefs({ tape: { ...prefs.tape, width } })} />
          <div className={styles.row}>
            <Button size="sm" disabled={shown >= tapes} onClick={() => store.board?.showTape(true)}>Show all</Button>
            <Button size="sm" disabled={!shown} onClick={() => store.board?.showTape(false)}>Cover all</Button>
            <Button size="sm" disabled={!tapes} onClick={onCards}>Make cards</Button>
          </div>
        </Panel>
      );
    case 'text':
      return (
        <Panel title="Text" side={side} onClose={onClose}>
          <p className={styles.hint}>Tap the page to type there, or tap some text to change it.</p>
          <Swatches label="Colour" colours={INKS} value={prefs.text.colour} onChange={(colour) => setPrefs({ text: { ...prefs.text, colour } })} />
          <Slider label="Size" min={8} max={48} step={1} unit=" pt" value={prefs.text.size} onChange={(size) => setPrefs({ text: { ...prefs.text, size } })} />
        </Panel>
      );
    case 'lasso':
      return (
        <Panel title="Lasso" side={side} onClose={onClose}>
          <p className={styles.hint}>Draw around something to pick it up, or tap it. With a pen, draw around it and hold still.</p>
          <Button size="sm" onClick={() => {
            store.board?.selectAll();
            onClose();
          }}>Select the whole page</Button>
        </Panel>
      );
    default:
      return (
        <Panel title={tool === 'laser' ? 'Laser pointer' : 'Move the page'} side={side} onClose={onClose}>
          <p className={styles.hint}>{tool === 'laser' ? 'Draws a red line that fades. Nothing is added to the page.' : 'Drag to move around without writing.'}</p>
        </Panel>
      );
  }
}
