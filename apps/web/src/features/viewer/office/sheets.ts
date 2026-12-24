import { OfficePackage } from './package';
import { child, descendants, elements, textOf, type Xml } from './xml';

export interface Sheet {
  name: string;
  rows: string[][];
  /** There was more than is kept here. */
  cut: boolean;
}

const MAX_ROWS = 5000;
const MAX_COLUMNS = 100;

export function readSheets(bytes: Uint8Array): Sheet[] {
  const file = new OfficePackage(bytes);
  const main = file.main();
  const book = child(file.xml(main), 'workbook');
  const relations = file.relations(main);
  const near = (type: string) => {
    const path = [...relations.values()].find((r) => r.type === type)?.target;
    return path ? file.xml(path) : undefined;
  };
  const shared = elements(child(near('sharedStrings'), 'sst'), 'si').map((si) => [...descendants(si, 't')].map(textOf).join(''));
  const isDate = dateStyles(near('styles'));
  return elements(child(book, 'sheets'), 'sheet').flatMap((entry): Sheet[] => {
    const path = relations.get(entry.attrs['r:id'] ?? '')?.target;
    const data = path && child(file.xml(path), 'worksheet', 'sheetData');
    if (!data) return [];
    const rows: string[][] = [];
    let cut = false;
    for (const row of elements(data, 'row')) {
      const at = Number(row.attrs.r ?? rows.length + 1) - 1;
      if (at >= MAX_ROWS) {
        cut = true;
        break;
      }
      while (rows.length < at) rows.push([]);
      const cells: string[] = [];
      for (const c of elements(row, 'c')) {
        const column = c.attrs.r ? columnOf(c.attrs.r) : cells.length;
        if (column >= MAX_COLUMNS) {
          cut = true;
          break;
        }
        while (cells.length < column) cells.push('');
        cells.push(value(c, shared, isDate));
      }
      rows.push(cells);
    }
    return [{ name: entry.attrs.name ?? '', rows, cut }];
  });
}

function columnOf(ref: string): number {
  let n = 0;
  for (const c of ref.match(/^[A-Z]+/)?.[0] ?? 'A') n = n * 26 + c.charCodeAt(0) - 64;
  return n - 1;
}

function value(cell: Xml, shared: string[], isDate: (style: number) => boolean): string {
  const raw = textOf(child(cell, 'v'));
  if (cell.attrs.t === 's') return shared[Number(raw)] ?? '';
  if (cell.attrs.t === 'inlineStr') return [...descendants(cell, 't')].map(textOf).join('');
  if (cell.attrs.t === 'b') return raw === '1' ? 'TRUE' : 'FALSE';
  if (raw === '' || cell.attrs.t === 'str' || cell.attrs.t === 'e') return raw;
  const n = Number(raw);
  if (!Number.isFinite(n)) return raw;
  if (isDate(Number(cell.attrs.s ?? 0)) && n > 0 && n < 2958466) {
    // Excel counts days from 30 December 1899.
    const iso = new Date(Math.round((n - 25569) * 86400) * 1000).toISOString();
    return n < 1 ? iso.slice(11, 16) : n % 1 ? iso.slice(0, 16).replace('T', ' ') : iso.slice(0, 10);
  }
  return String(Number(n.toPrecision(12)));
}

function dateStyles(xml: Xml | undefined): (style: number) => boolean {
  const styles = child(xml, 'styleSheet');
  const custom = new Map(elements(child(styles, 'numFmts'), 'numFmt').map((f) => [Number(f.attrs.numFmtId), f.attrs.formatCode ?? '']));
  const dates = elements(child(styles, 'cellXfs'), 'xf').map((x) => {
    const id = Number(x.attrs.numFmtId ?? 0);
    const code = custom.get(id);
    return code ? /[dmyh]/i.test(code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')) : (id >= 14 && id <= 22) || (id >= 45 && id <= 47);
  });
  return (style) => dates[style] ?? false;
}

export const sheetText = (sheet: Sheet): string =>
  [sheet.name, ...sheet.rows.map((r) => r.join('\t').trimEnd())].filter(Boolean).join('\n');
