import { memo, useMemo } from 'react';
import { PageArea } from '../PageArea';
import { Waiting } from '../Problem';
import type { ViewerProps } from '../types';
import { OfficeProblem } from './OfficeProblem';
import styles from './office.module.css';
import type { Sheet } from './sheets';
import { useOffice } from './useOffice';

const SHOWN_ROWS = 1000;

export default function SheetsView({ blob, target, bar, onDownload }: ViewerProps) {
  const { model, problem } = useOffice(blob, 'sheet');
  if (problem) return <OfficeProblem problem={problem} onDownload={onDownload} />;
  if (!model) return <Waiting />;
  return (
    <PageArea unit="sheet" total={model.length} ready target={target} bar={bar}>
      <div className={styles.sheets}>{model.map((s, i) => <SheetTable key={i} sheet={s} number={i + 1} />)}</div>
    </PageArea>
  );
}

const letter = (n: number): string => (n < 26 ? '' : letter(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + (n % 26));

export const SheetTable = memo(function SheetTable({ sheet, number }: { sheet: Sheet; number: number }) {
  const width = useMemo(() => Math.max(1, ...sheet.rows.map((r) => r.length)), [sheet]);
  const rows = sheet.rows.slice(0, SHOWN_ROWS);
  return (
    <section {...(number ? { 'data-page': number } : {})}>
      {sheet.name && <h2>{sheet.name}</h2>}
      {rows.length ? (
        <div className={styles.grid}>
          <table>
            <thead data-nofind><tr><th aria-label="Row" />{Array.from({ length: width }, (_, c) => <th key={c}>{letter(c)}</th>)}</tr></thead>
            <tbody>
              {rows.map((row, r) => (
                <tr key={r}>
                  <th data-nofind>{r + 1}</th>
                  {Array.from({ length: width }, (_, c) => <td key={c} className={/^-?[\d.,]+%?$/.test(row[c] ?? '') ? styles.number : undefined}>{row[c]}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className={styles.quiet}>This sheet is empty.</p>}
      {(sheet.cut || sheet.rows.length > SHOWN_ROWS) && <p className={styles.quiet}>Only the first {rows.length} rows are shown. Download the file to see all of it.</p>}
    </section>
  );
});
