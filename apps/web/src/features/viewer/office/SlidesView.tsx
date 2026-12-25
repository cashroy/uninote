import { type CSSProperties, memo } from 'react';
import { PageArea } from '../PageArea';
import { Waiting } from '../Problem';
import type { ViewerProps } from '../types';
import { OfficeProblem } from './OfficeProblem';
import styles from './office.module.css';
import type { Shape, Slide, SlideLine } from './slides';
import { Tex } from './Tex';
import { useOffice, usePictures } from './useOffice';

/** Slides laid out as they were made, in the app's own font. Everything is a share of the slide's width. */
export default function SlidesView({ blob, target, bar, onDownload }: ViewerProps) {
  const { model, problem } = useOffice(blob, 'slides');
  const urls = usePictures(model?.images);
  if (problem) return <OfficeProblem problem={problem} onDownload={onDownload} />;
  if (!model) return <Waiting />;
  return (
    <PageArea unit="slide" total={model.slides.length} ready target={target} bar={bar} className={styles.deck} pageSize={model.size}>
      {model.slides.map((slide, i) => <OneSlide key={i} slide={slide} number={i + 1} ratio={model.ratio} urls={urls} />)}
    </PageArea>
  );
}

/** One slide. The part marked `data-paper` is what can be written on. */
export const OneSlide = memo(function OneSlide({ slide, number, ratio, urls }: { slide: Slide; number: number; ratio: number; urls: Record<string, string> }) {
  return (
    <section data-page={number} aria-label={`Slide ${number}${slide.title && `: ${slide.title}`}`}>
      <div data-paper className={styles.slide} style={{ aspectRatio: ratio, background: slide.background }}>
        {slide.shapes.map((s, i) => <OneShape key={i} shape={s} urls={urls} />)}
      </div>
      {slide.notes && <details className={styles.notes}><summary>Speaker notes</summary><p>{slide.notes}</p></details>}
    </section>
  );
});

const share = (n: number) => `${(n * 100).toFixed(3)}%`;

function OneShape({ shape: s, urls }: { shape: Shape; urls: Record<string, string> }) {
  const url = s.image && urls[s.image];
  const style: CSSProperties = {
    left: share(s.x), top: share(s.y), width: share(s.w), height: share(s.h), justifyContent: s.anchor,
    ...(s.turn ? { rotate: `${s.turn}deg` } : {}), ...(s.fill ? { background: s.fill } : {}), ...(s.line ? { border: `max(1px, 0.1cqw) solid ${s.line}` } : {}),
    ...(s.round ? { borderRadius: '1.5cqw' } : {}),
  };
  return (
    <div className={styles.shape} style={style} data-block>
      {url && <img src={url} alt={s.alt ?? ''} />}
      {(s.missing || (s.image && !url)) && <span className={styles.missing}>{s.alt || s.missing || 'Picture'}</span>}
      {s.table ? (
        <table>
          <tbody>{s.table.map((row, r) => <tr key={r}>{row.map((cell, c) => <td key={c}><Lines lines={cell} /></td>)}</tr>)}</tbody>
        </table>
      ) : (
        s.lines.length > 0 && <div className={styles.lines}><Lines lines={s.lines} /></div>
      )}
    </div>
  );
}

function Lines({ lines }: { lines: SlideLine[] }) {
  return lines.map((l, i) => (
    <p key={i} style={{ textAlign: l.align, paddingLeft: l.bullet ? `${2 + l.depth * 2.4}cqw` : l.depth ? `${l.depth * 2.4}cqw` : undefined, fontSize: `${(l.runs[0]?.size ?? 0.02) * 100}cqw` }}>
      {l.bullet && <span className={styles.bullet} data-nofind>{l.bullet}</span>}
      {l.runs.map((r, j) => {
        const style: CSSProperties = {
          fontSize: `${r.size * 100}cqw`, ...(r.colour ? { color: r.colour } : {}), ...(r.bold ? { fontWeight: 700 } : {}), ...(r.italic ? { fontStyle: 'italic' } : {}),
          ...(r.underline ? { textDecoration: 'underline' } : {}),
        };
        if (r.math) return <span key={j} style={style}><Tex tex={r.math} /></span>;
        return r.href ? <a key={j} style={style} href={r.href} target="_blank" rel="noopener noreferrer">{r.text}</a> : <span key={j} style={style}>{r.text}</span>;
      })}
    </p>
  ));
}
