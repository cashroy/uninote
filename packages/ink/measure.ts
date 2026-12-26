// How much room ink takes. Run: npx vitest run --config packages/ink/measure.config.ts
import 'fake-indexeddb/auto';
import { writeSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { newId, openDatabase } from '@uninote/core';
import { expect, it } from 'vitest';
import { thin } from './src/codec';
import { PageDoc } from './src/doc';
import { writeSaves } from './src/session';
import { writePages } from './src/sample';

const kb = (n: number) => `${(n / 1024).toFixed(0)} KB`;
for (const [name, words, wordsPerMinute] of [['A 60-minute lecture, 22 words a minute', 1320, 22], ['A very full hour, 20,000 strokes', 3800, 64]] as const) {
  it(name, { timeout: 60_000 }, async () => {
    const db = await openDatabase({ name: `size-${newId()}` });
    const pages = writePages({ words, wordsPerMinute });
    const strokes = pages.flat().length;
    let raw = 0;
    let kept = 0;
    let parts = 0;
    for (const page of pages) {
      let now = 0;
      const doc = new PageDoc(() => now);
      let since = 0;
      for (const e of page) {
        if (e.kind !== 'stroke') continue;
        now = e.at;
        raw += e.points.length / 6;
        const points = thin(e.points);
        kept += points.length / 6;
        const save = async () => {
          const saves = doc.takeSaves();
          parts += saves.length;
          await db.write((tx) => writeSaves(tx, 'page', saves));
        };
        if (since && now - since > 400) {
          await save();
          since = 0;
        }
        since ||= now;
        doc.change([{ ...e, points }]);
        if (e === page.at(-1)) await save();
      }
    }
    const { tables } = await db.log.snapshot();
    const chunks = tables.inkChunks!;
    const log = JSON.stringify((await db.log.since(0)).filter((c) => c.table === 'inkChunks'));
    const stored = JSON.stringify(chunks);
    const ink = chunks.reduce((s, c) => s + Object.entries(c).reduce((n, [k, v]) => n + (/^p\d/.test(k) ? (v as string).length : 0), 0), 0);
    writeSync(1, [
      `${name}: ${pages.length} pages, ${strokes} strokes, ${raw} samples reported, ${kept} kept (${(kept / strokes).toFixed(1)} a stroke), ${parts} saves, ${chunks.length} chunks`,
      `  ink alone     ${kb(ink)} as text, ${((ink * 0.75) / strokes).toFixed(1)} bytes a stroke packed`,
      `  database      ${kb(stored.length)}`,
      `  change log    ${kb(log.length)}, ${kb(gzipSync(log).length)} compressed for Drive`,
      `  snapshot      ${kb(gzipSync(stored).length)} compressed for Drive`,
      `  as plain JSON ${kb(JSON.stringify(pages).length * 0 + raw * 30)} would be needed for the samples`,
    ].join('\n') + '\n');
    expect(strokes).toBeGreaterThan(1000);
  });
}
