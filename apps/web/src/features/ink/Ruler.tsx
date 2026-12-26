import { Board } from '@uninote/ink';
import { IconButton, IconClose, IconTurnLeft, IconTurnRight } from '@uninote/ui';
import styles from './ink.module.css';
import { type BoardStore, useFollow } from './store';

const STEP = Math.PI / 12;

/** A ruler to draw along. The page itself handles dragging it, so the pencil can still reach its edges. */
export function Ruler({ store }: { store: BoardStore }) {
  const board = useFollow(store, (b) => !!b.ruler);
  const r = board?.ruler;
  if (!board || !r) return null;
  const turn = (by: number) => board.setRuler({ ...r, angle: Math.round((r.angle + by) / STEP) * STEP });
  const degrees = ((Math.round((-r.angle * 180) / Math.PI) % 180) + 180) % 180;
  return (
    <>
      <div className={styles.ruler} style={{ transform: `translate(${r.x}px, ${r.y}px) rotate(${r.angle}rad)`, height: Board.RULER, marginTop: -Board.RULER / 2 }} />
      <div role="group" aria-label="Ruler" className={styles.rulerTools} style={{ transform: `translate(${r.x}px, ${r.y}px)` }}>
        <IconButton icon={IconTurnLeft} label="Turn the ruler left" onClick={() => turn(-STEP)} />
        <output>{degrees}°</output>
        <IconButton icon={IconTurnRight} label="Turn the ruler right" onClick={() => turn(STEP)} />
        <IconButton icon={IconClose} label="Put the ruler away" onClick={() => board.setRuler(null)} />
      </div>
    </>
  );
}
