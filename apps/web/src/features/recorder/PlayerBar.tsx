import type { RecordingMark } from '@uninote/core';
import { IconButton, IconPause, IconPin, IconPlay, IconTurnLeft, IconTurnRight, Select } from '@uninote/ui';
import type { ReactNode } from 'react';
import { clockText } from '../search/place';
import styles from './recorder.module.css';
import { type Player, SPEEDS } from './usePlayer';

export function PlayerBar({ player, marks, onMark, children }: { player: Player; marks: readonly RecordingMark[]; onMark?: () => void; children?: ReactNode }) {
  const { time, total, playing, ready } = player;
  return (
    <section className={styles.player} aria-label="Player">
      {children}
      <div className={styles.track}>
        <span aria-hidden>{clockText(time)}</span>
        <div className={styles.seek}>
          <input
            type="range" min={0} max={Math.max(1, Math.floor(total))} step={1} value={Math.min(Math.floor(time), Math.floor(total))} aria-label="Position"
            aria-valuetext={`${clockText(time)} of ${clockText(total)}`} onChange={(e) => player.seek(Number(e.target.value))}
          />
          {total > 0 && marks.map((m) => <i key={m.at} style={{ left: `calc(8px + (100% - 16px) * ${m.at / total})` }} />)}
        </div>
        <span aria-hidden>{clockText(total)}</span>
      </div>
      <div className={styles.buttonsRow}>
        <div className={styles.speed}>
          <Select label="Speed" hideLabel options={SPEEDS.map((s) => ({ value: String(s), label: `${s}×` }))} value={String(player.speed)} onChange={(s) => player.setSpeed(Number(s))} />
        </div>
        <div>
          <button type="button" className={styles.skip} aria-label="Back 15 seconds" onClick={() => player.skip(-15)}><IconTurnLeft /><span>15</span></button>
          <button type="button" className={styles.play} aria-label={playing ? 'Pause' : 'Play'} disabled={!ready} onClick={player.toggle}>{playing ? <IconPause /> : <IconPlay />}</button>
          <button type="button" className={styles.skip} aria-label="Forward 15 seconds" onClick={() => player.skip(15)}><span>15</span><IconTurnRight /></button>
        </div>
        <div>{onMark && <IconButton icon={IconPin} label="Mark this moment" onClick={onMark} />}</div>
      </div>
    </section>
  );
}
