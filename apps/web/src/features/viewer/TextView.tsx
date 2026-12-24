import { memo, useEffect, useMemo, useState } from 'react';
import { MarkdownView } from '../notes/MarkdownView';
import { decodeText, notebookToMarkdown, plainText, splitText } from '../search/text/split';
import { readCsv } from './csv';
import { extension, formatOf } from './format';
import { SheetTable } from './office/SheetsView';
import officeStyles from './office/office.module.css';
import { PageArea } from './PageArea';
import { Problem, Waiting } from './Problem';
import { cutTokens, type Token, tokensOf } from './tokens';
import type { ViewerProps } from './types';
import styles from './viewer.module.css';

const MAX_SHOWN = 3e6;
const MAX_COLOURED = 400_000;
const MAX_FORMATTED = 600_000;

/** Text, code, Markdown, notebooks and tables of values. Web pages show as code, never as a page. */
export default function TextView({ blob, file, target, bar, onDownload }: ViewerProps) {
  const [text, setText] = useState<string | null>();
  useEffect(() => {
    let stopped = false;
    blob.slice(0, MAX_SHOWN).arrayBuffer().then((b) => !stopped && setText(decodeText(new Uint8Array(b))), () => !stopped && setText(null));
    return () => {
      stopped = true;
    };
  }, [blob]);
  const ending = extension(file.name);
  const format = formatOf(file);
  const cut = blob.size > MAX_SHOWN;
  const shown = useMemo(() => {
    if (text === undefined || text === null) return undefined;
    if (ending === 'csv' || ending === 'tsv') return { type: 'table' as const, rows: readCsv(text, ending === 'tsv'), parts: splitText(text) };
    if ((format === 'markdown' || format === 'notebook') && text.length < MAX_FORMATTED) {
      let body = text;
      try {
        if (format === 'notebook') body = notebookToMarkdown(text);
        return { type: 'markdown' as const, body, parts: splitText(body).map(plainText) };
      } catch {
        // Not really a notebook, so it is shown as it is.
      }
    }
    const parts = splitText(text);
    const coloured = format !== 'text' && text.length < MAX_COLOURED;
    const pieces = coloured ? cutTokens(tokensOf(text, ending || file.name.toLowerCase()), parts.map((p) => p.length)) : parts.map((p): Token[] => [[p, '']]);
    let line = 1;
    const starts = parts.map((p) => {
      const at = line;
      line += p.split('\n').length - 1;
      return at;
    });
    return { type: 'text' as const, parts, pieces, starts, code: format !== 'text' && format !== 'markdown' };
  }, [text, format, ending, file.name]);
  if (text === null) return <Problem onDownload={onDownload}>This file could not be read.</Problem>;
  if (!shown) return <Waiting />;
  if (!text) return <Problem title="This file is empty">There is nothing in it to show.</Problem>;
  const partText = shown.type === 'text' ? undefined : (page: number) => shown.parts[page - 1]?.trim().split(/\s+/).slice(0, 8).join(' ');
  return (
    <PageArea unit="part" total={shown.parts.length} ready target={target} bar={bar} partText={partText}>
      {shown.type === 'table' ? (
        <div className={officeStyles.sheets}><SheetTable sheet={{ name: '', rows: shown.rows, cut } as never} number={0} /></div>
      ) : shown.type === 'markdown' ? (
        <MarkdownView body={shown.body} className={styles.markdown} />
      ) : (
        <div className={shown.code ? styles.code : styles.text}>
          {shown.pieces.map((tokens, i) => (
            <Part key={i} number={i + 1} tokens={tokens} last={i === shown.pieces.length - 1} {...(shown.code ? { line: shown.starts[i] } : {})} />
          ))}
        </div>
      )}
      {cut && shown.type !== 'table' && <p className={styles.cut}>Only the start of this file is shown. Download it to see the rest.</p>}
    </PageArea>
  );
}

const Part = memo(function Part({ number, tokens, line, last }: { number: number; tokens: Token[]; line?: number; last: boolean }) {
  const text = tokens.map((t) => t[0]).join('');
  const lines = text.split('\n').length - (text.endsWith('\n') && !last ? 1 : 0);
  return (
    <section data-page={number}>
      {line !== undefined && <pre className={styles.lines} aria-hidden data-nofind>{Array.from({ length: lines }, (_, i) => line + i).join('\n')}</pre>}
      <pre>{tokens.map(([t, className], i) => (className ? <span key={i} className={className}>{t}</span> : t))}</pre>
    </section>
  );
});
