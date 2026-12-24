import { useEffect, useRef } from 'react';
import styles from './recorder.module.css';
import type { RecorderService } from './service';

const BARS = 32;

/** How loud it was over the last few seconds. Only for the eye: silence is also said in words. */
export function Level({ service, on }: { service: RecorderService; on: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bars = [...(box.current?.children ?? [])] as HTMLElement[];
    const past = Array.from({ length: BARS }, () => 0);
    let peak = 0;
    const look = setInterval(() => (peak = Math.max(peak, on ? (service.level() ?? 0) : 0)), 30);
    const move = setInterval(() => {
      past.push(peak);
      past.shift();
      peak = 0;
      bars.forEach((bar, i) => bar.style.setProperty('--level', String(Math.max(0.06, past[i]!))));
    }, 100);
    return () => {
      clearInterval(look);
      clearInterval(move);
    };
  }, [service, on]);
  return <div ref={box} className={styles.level} aria-hidden>{Array.from({ length: BARS }, (_, i) => <i key={i} />)}</div>;
}
