import { describe, expect, it } from 'vitest';
import type { Fault } from '../src/fake/google';
import { clone, contents, type Device, device, settle, world } from './helpers';

/**
 * Three to five devices edit, delete, go offline, restart and are cloned in a random order, while
 * Google drops connections, limits requests, loses answers and shows old listings. At the end every
 * device must hold exactly the same records, and every word ever typed must still be somewhere.
 *
 * Each edit adds a new word to the text already there. So a word can only be missing if some version
 * of a note was thrown away. To repeat a failure: SYNC_SEED=<n> npx vitest run packages/sync
 * For a longer run: SYNC_RUNS=500 SYNC_FROM=1000
 */
const seeds = process.env.SYNC_SEED ? Array.from({ length: Number(process.env.SYNC_RUNS ?? 1) }, () => Number(process.env.SYNC_SEED)) : Array.from({ length: Number(process.env.SYNC_RUNS ?? 24) }, (_, i) => i + Number(process.env.SYNC_FROM ?? 1));

async function run(seed: number) {
  let calm = false;
  const faults = { count: 0 };
  const w = world({
    seed,
    lag: () => (calm ? 0 : Math.floor(w.random() * 20_000)),
    fault: ({ path }): Fault | undefined => {
      if (calm || w.random() > 0.22) return undefined;
      faults.count++;
      const pick = w.random();
      if (pick < 0.2) return { kind: 'cut', when: 'before' };
      if (pick < 0.45) return { kind: 'cut', when: 'after' };
      if (pick < 0.6) return { kind: 'cut', when: 'halfway' };
      if (pick < 0.75) return { kind: 'error', status: 403, reason: 'userRateLimitExceeded' };
      if (pick < 0.85) return { kind: 'error', status: 429, reason: 'rateLimitExceeded', retryAfter: 3 };
      if (pick < 0.95) return { kind: 'error', status: 503, reason: 'backendError' };
      return path.startsWith('/drive/v3/files') ? { kind: 'slow', ms: 20_000 } : undefined;
    },
  });
  const r = w.random;
  const pick = <T>(list: readonly T[]): T | undefined => list[Math.floor(r() * list.length)];
  // Clocks that disagree by up to ten minutes.
  // Parts of a few records each, so that snapshots have many, and they are cleared away while others still read.
  const engine = { compactAfter: 4, partScale: 1 / 256, timing: { partGrace: 40_000 } };
  const make = (name: string, database?: string) => device(w, { name, skew: Math.floor((r() - 0.5) * 1_200_000), engine, ...(database ? { database } : {}) });
  const devices: Device[] = [];
  for (let i = 0; i < 3 + Math.floor(r() * 2); i++) devices.push(await make(`d${i}`));
  const words = new Set<string>();
  const uploads = new Set<string>();
  let clones = 0;

  const act = async (d: Device) => {
    const { db } = d;
    const notes = await db.notes.list();
    const papers = await db.papers.list();
    const what = r();
    if (what < 0.12) {
      await db.papers.create({ name: `P${words.size}` });
    } else if (what < 0.3) {
      const word = `w${words.size}`;
      words.add(word);
      await db.notes.create({ title: word, body: word, paperId: pick(papers)?.id ?? null });
    } else if (what < 0.62) {
      const note = pick(notes);
      if (!note) return;
      const word = `w${words.size}`;
      words.add(word);
      await db.notes.update(note.id, (n) => ({ body: `${n.body} ${word}` }));
    } else if (what < 0.68) {
      const note = pick(notes);
      if (note) await db.notes.update(note.id, { title: `t${Math.floor(r() * 1000)}` });
    } else if (what < 0.74) {
      const note = pick(notes);
      if (note) await db.notes.remove(note.id);
    } else if (what < 0.78) {
      const gone = pick(await db.notes.list({ deleted: 'only' }));
      if (gone) await db.notes.restore(gone.id);
    } else if (what < 0.86) {
      const paper = pick(papers);
      if (!paper) return;
      const text = `file ${Math.floor(r() * 6)}`;
      uploads.add(text);
      const { file } = await d.files.add(new Blob([text]), `${text}.txt`);
      await db.items.create({ paperId: paper.id, type: 'file', title: text, fileId: file.id, week: Math.floor(r() * 3) });
    } else if (what < 0.92) {
      const paper = pick(papers);
      if (paper) await db.papers.update(paper.id, { name: `R${Math.floor(r() * 1000)}` });
    } else if (what < 0.95) {
      const item = pick(await db.items.list());
      if (item) await db.items.update(item.id, { week: Math.floor(r() * 12) });
    } else if (what < 0.97) {
      const item = pick(await db.items.list());
      if (item) await db.items.remove(item.id);
    } else if (what < 0.985) {
      await d.restart();
    } else if (clones < 1 && devices.length < 5) {
      clones++;
      devices.push(await make(`clone of ${d.name}`, await clone(db)));
    }
  };

  for (let step = 0; step < 110; step++) {
    w.forward(Math.floor(r() * 30_000));
    const d = pick(devices)!;
    if (r() < 0.08) d.online = !d.online;
    if (r() < 0.62) await act(d);
    // Often two at once, so that uploads and compaction overlap, and sometimes typing goes on during a sync.
    else if (r() < 0.5) await Promise.all([d.sync(), pick(devices)!.sync(), ...(r() < 0.5 ? [act(pick(devices)!)] : [])]);
    else await d.sync();
  }
  calm = true;
  for (const d of devices) d.online = true;
  // One last edit each. Two copies that never write again are the same device as far as anyone can tell.
  for (const d of devices) {
    const word = `w${words.size}`;
    words.add(word);
    await d.db.notes.create({ title: word, body: word });
  }
  await settle(w, devices, 8);

  const [first, ...rest] = await Promise.all(devices.map((d) => contents(d.db)));
  if (process.env.SYNC_DEBUG) {
    const all = [first!, ...rest];
    const files = [...w.google.user('alex@example.com').files.values()].filter((f) => f.appProperties.uninote === 'records');
    for (const t of Object.keys(first!)) {
      for (const id of new Set(all.flatMap((c) => c[t]!.map((x) => x.id)))) {
        const versions = all.map((c) => JSON.stringify(c[t]!.find((x) => x.id === id), (_k, v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v)));
        if (new Set(versions).size > 1) process.stdout.write(`${t} ${id}\n${versions.map((v, i) => `   ${devices[i]!.name} ${devices[i]!.db.deviceId} ${v}`).join('\n')}\n`);
      }
    }
    for (const f of files) process.stdout.write(`${f.id} ${f.name}\n`);
    for (const d of devices) process.stdout.write(`${d.name} ${JSON.stringify(await d.db.local.get('sync', 'state'))}\n`);
  }
  for (const [i, other] of rest.entries()) expect(other, `${devices[i + 1]!.name} differs from ${devices[0]!.name}, seed ${seed}`).toEqual(first);
  // Every snapshot is complete, and what nothing points to has been cleared away.
  const hiddenFiles = [...w.google.user('alex@example.com').files.values()].filter((f) => f.space === 'appDataFolder');
  const states = await Promise.all(devices.map(async (d) => (await d.db.local.get<{ own: { id: string; parts?: { id: string }[] }[]; refs: Record<string, string[]> }>('sync', 'state'))!));
  const pointedTo = new Set(states.flatMap((s) => s.own.flatMap((f) => (f.parts ?? []).map((p) => p.id))));
  for (const id of pointedTo) expect(hiddenFiles.some((f) => f.id === id), `part ${id} is missing, seed ${seed}`).toBe(true);
  const kept = new Set(first!.notes!.flatMap((n) => String(n.body).split(' ')));
  expect([...words].filter((word) => !kept.has(word)), `lost words, seed ${seed}`).toEqual([]);
  expect(new Set(devices.map((d) => d.db.deviceId)).size, 'every copy ends with an id of its own').toBe(devices.length);
  for (const d of devices) expect(d.engine.state.status).toBe('idle');

  // Every file still in the app is in Drive exactly once.
  const live = await devices[0]!.db.items.list();
  const open = new Set((await devices[0]!.db.papers.list()).map((p) => p.id));
  const expected = new Set(live.filter((i) => open.has(i.paperId)).map((i) => i.fileId));
  const user = w.google.user('alex@example.com');
  const drive = [...user.files.values()].filter((f) => f.appProperties.uninote === 'file' && !w.google.trashed(user, f) && expected.has(f.appProperties.hash!));
  expect(drive.map((f) => f.appProperties.hash).sort(), `files in Drive, seed ${seed}`).toEqual([...expected].sort());
  const words_ = words.size;
  const conflicts = first!.notes!.filter((n) => n.conflictOf).length;
  for (const d of devices) {
    d.engine.stop();
    d.db.close();
  }
  return { devices: devices.length, words: words_, conflicts, faults: faults.count, requests: w.google.requests.length, clones, parts: hiddenFiles.filter((f) => f.appProperties.uninote === 'part').length, used: pointedTo.size };
}

describe('many devices at once', () => {
  it.each(seeds)('ends up the same everywhere and loses nothing, seed %i', async (seed) => {
    const result = await run(seed);
    if (process.env.SYNC_VERBOSE) process.stdout.write(`${seed} ${JSON.stringify(result)}\n`);
    expect(result.faults).toBeGreaterThan(0);
  }, 60_000);
});
