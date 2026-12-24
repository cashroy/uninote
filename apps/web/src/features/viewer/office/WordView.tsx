import { Fragment, memo, type ReactNode } from 'react';
import { PageArea } from '../PageArea';
import { Waiting } from '../Problem';
import type { ViewerProps } from '../types';
import { OfficeProblem } from './OfficeProblem';
import styles from './office.module.css';
import { Tex } from './Tex';
import { useOffice, usePictures } from './useOffice';
import type { Block, Run } from './word';

export default function WordView({ blob, target, bar, onDownload }: ViewerProps) {
  const { model, problem } = useOffice(blob, 'word');
  const urls = usePictures(model?.images);
  if (problem) return <OfficeProblem problem={problem} onDownload={onDownload} />;
  if (!model) return <Waiting />;
  return (
    <PageArea unit={model.unit} total={model.pages.length} ready target={target} bar={bar}>
      <article className={styles.word}>
        {model.pages.map((blocks, i) => (
          <section key={i} data-page={i + 1} className={model.unit === 'page' ? styles.page : undefined}><Blocks blocks={blocks} urls={urls} /></section>
        ))}
      </article>
    </PageArea>
  );
}

const Blocks = memo(function Blocks({ blocks, urls }: { blocks: Block[]; urls: Record<string, string> }) {
  return blocks.map((b, i) => <OneBlock key={i} block={b} urls={urls} />);
});

function OneBlock({ block, urls }: { block: Block; urls: Record<string, string> }) {
  if (block.type === 'table') {
    return (
      <div className={styles.table}>
        <table>
          <tbody>
            {block.rows.map((row, r) => (
              <tr key={r}>{row.map((c, i) => <td key={i} colSpan={c.span}><Blocks blocks={c.blocks} urls={urls} /></td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  const only = block.runs.length === 1 && block.runs[0]!.math !== undefined;
  const content = block.runs.map((run, i) => <OneRun key={i} run={run} urls={urls} block={only} />);
  const style = block.align ? { textAlign: block.align } : undefined;
  if (block.heading) {
    const Heading = `h${Math.min(6, block.heading + 1)}` as 'h2';
    return <Heading style={style} data-level={block.heading}>{block.list && `${block.list.label} `}{content}</Heading>;
  }
  if (block.list) {
    return <p className={styles.item} style={{ marginLeft: `${1.6 * (block.list.depth + 1)}em` }}><span>{block.list.label}</span>{content}</p>;
  }
  return <p style={style}>{content}</p>;
}

function OneRun({ run, urls, block }: { run: Run; urls: Record<string, string>; block: boolean }) {
  if (run.math !== undefined) return <Tex tex={run.math} block={block} />;
  if (run.image) {
    const url = urls[run.image];
    return url ? <img src={url} alt={run.alt ?? ''} /> : <span className={styles.missing}>{run.alt || 'Picture'}</span>;
  }
  let out: ReactNode = run.text;
  if (run.bold) out = <strong>{out}</strong>;
  if (run.italic) out = <em>{out}</em>;
  if (run.underline && !run.href) out = <u>{out}</u>;
  if (run.strike) out = <s>{out}</s>;
  if (run.position === 'super') out = <sup>{out}</sup>;
  if (run.position === 'sub') out = <sub>{out}</sub>;
  return run.href ? <a href={run.href} target="_blank" rel="noopener noreferrer">{out}</a> : <Fragment>{out}</Fragment>;
}
