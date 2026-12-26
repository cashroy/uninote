import type { Database, FileStore, InkPage, Item, SourceRef } from '@uninote/core';
import { bounds, dropCanvas, loadDoc, overlaps, placeWords, renderRegion, tapeCards, typedText, writing } from '@uninote/ink';
import { keepPicture } from '../notes/pictures';
import { addItem, restoreItems } from '../papers/items';
import { placeName, type Written } from './document';
import { PictureBox } from './pictures';
import { docPageOf } from './words';

/**
 * Cards from tape: the part of the page around a strip, with the tape on for the front and lifted for the back. They are
 * ordinary cards in an ordinary deck, one deck for each notebook or document. Their ids are made from the strip, so
 * making them twice, or on two devices, gives the same cards, and going over them is never forgotten.
 */
export interface Made {
  added: number;
  /** Were there already. Their pictures are brought up to date. */
  kept: number;
  itemId: string;
}
interface Options {
  item: Item;
  /** All pages, in order. */
  pages: readonly InkPage[];
  /** The ones to look at. */
  from: readonly InkPage[];
  /** Only these strips. */
  only?: ReadonlySet<string>;
  doc: Written | null;
  hidden: readonly boolean[];
  signal: AbortSignal;
}

/** Moving a strip gives it a new id but keeps when it was put down, so that is what a card is known by. */
const cardIdOf = (deckId: string, pageId: string, at: number) => `${deckId}/${pageId}/${Math.round(at / 10)}`;
const PICTURE = /^!\[[^\]]*\]\(uninote:files\/[\w-]+\)$/;

export async function countTape(db: Database, pages: readonly Pick<InkPage, 'id'>[]): Promise<number> {
  let n = 0;
  for (const { id } of pages) n += (await loadDoc(db, id)).all().filter((e) => e.kind === 'tape').length;
  return n;
}

export async function makeTapeCards(db: Database, files: FileStore, o: Options): Promise<Made> {
  const { item, pages, doc } = o;
  const deck = await deckFor(db, item);
  const box = new PictureBox(db, files);
  const cards: { id: string; front: string; back: string; source: SourceRef }[] = [];
  try {
    for (const page of o.from) {
      const ink = await loadDoc(db, page.id);
      const index = pages.findIndex((p) => p.id === page.id);
      const name = placeName(pages, index, doc).replace(/^[A-Z]/, (c) => c.toLowerCase());
      const strips = tapeCards(ink, page).filter((t) => !o.only || o.only.has(t.tape));
      if (!strips.length) continue;
      for (const e of ink.all()) if (e.kind === 'image') await box.get(e.file);
      const words = placeWords(page.reading?.text ?? '', writing(ink), page);
      for (const { tape, area } of strips) {
        o.signal.throwIfAborted();
        const strip = ink.get(tape)!;
        // As sharp as a phone shows it.
        const scale = 2;
        const under = doc?.under.has(page.id) ? await doc.picture(page, area, scale, { signal: o.signal }) : null;
        const side = async (revealed: ReadonlySet<string>, alt: string) => {
          const canvas = renderRegion(ink.near(area), page, area, scale, { pictures: box.map, hidden: [!!o.hidden[0], !!o.hidden[1]], revealed, ...(under ? { under: { image: under, area } } : {}) });
          const file = await pictureFile(upright(canvas, page.turned), `Card from ${item.title}`);
          return `![${alt.replace(/[[\]\\\n]+/g, ' ').trim()}](${await keepPicture(files, file)})`;
        };
        const covered = bounds(strip);
        const answer = [typedText({ all: () => ink.near(covered).filter((e) => e.kind !== 'tape') }), words.filter((w) => !w.rough && overlaps(w.box, covered)).map((w) => w.text).join(' ')].filter(Boolean).join(' ');
        const front = await side(new Set(), `Part of ${name}, with tape over the answer`);
        const back = await side(new Set([tape]), answer ? `Under the tape: ${answer}` : `The same part of ${name}, without the tape`);
        if (under) dropCanvas(under);
        cards.push({
          id: cardIdOf(deck.deckId, page.id, strip.at), front, back,
          source: { itemId: item.id, page: doc ? docPageOf(pages, index) : index + 1, ...(page.docPage ? {} : { inkPage: page.id }) },
        });
      }
    }
  } finally {
    box.close();
  }
  if (!cards.length) return { added: 0, kept: 0, itemId: deck.itemId };
  // The whole deck was deleted before. Asking for cards again brings it back, with what was learned.
  if ((await db.items.get(deck.itemId, { deleted: 'include' }))?.deletedAt) await restoreItems(db, [deck.itemId]);
  return db.write(async (tx) => {
    const now = (await tx.items.get(item.id)) ?? item;
    const title = `${item.title}, from tape`;
    if (!(await tx.decks.get(deck.deckId))) await tx.decks.create({ id: deck.deckId, paperId: now.paperId, title, sources: [{ itemId: item.id, page: null }] });
    if (!(await tx.items.get(deck.itemId))) await addItem(tx, { id: deck.itemId, paperId: now.paperId, type: 'deck', title, week: now.week, deckId: deck.deckId });
    let position = Math.max(-1, ...(await tx.cards.list({ where: { deckId: deck.deckId }, deleted: 'include' })).map((c) => c.position));
    let [added, kept] = [0, 0];
    for (const { id, front, back, source } of cards) {
      const card = await tx.cards.get(id, { deleted: 'include' });
      // Taken out by the student. It stays out.
      if (card?.deletedAt) continue;
      if (card) {
        kept++;
        // Only what the student has not changed.
        await tx.cards.update(id, { source, ...(PICTURE.test(card.front) ? { front } : {}), ...(PICTURE.test(card.back) ? { back } : {}) });
      } else {
        added++;
        await tx.cards.create({ id, deckId: deck.deckId, front, back, position: ++position, source });
      }
    }
    return { added, kept, itemId: deck.itemId };
  });
}

/** The deck for this notebook. A new one only after the last was deleted for good. */
async function deckFor(db: Database, item: Item): Promise<{ deckId: string; itemId: string }> {
  for (let n = 1; ; n++) {
    const end = n > 1 ? `-${n}` : '';
    const itemId = `${item.id}-tape${end}`;
    if (!(await db.items.get(itemId, { deleted: 'include' }))?.purgedAt) return { deckId: `${itemId}-deck`, itemId };
  }
}

async function pictureFile(canvas: HTMLCanvasElement, name: string): Promise<File> {
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
  dropCanvas(canvas);
  if (!blob) throw new Error('The picture for a card could not be made.');
  return new File([blob], `${name}.png`, { type: 'image/png' });
}
/** The way the student sees a page that was turned. */
function upright(canvas: HTMLCanvasElement, turned: InkPage['turned']): HTMLCanvasElement {
  if (!turned) return canvas;
  const out = document.createElement('canvas');
  [out.width, out.height] = turned % 180 ? [canvas.height, canvas.width] : [canvas.width, canvas.height];
  const ctx = out.getContext('2d')!;
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((turned * Math.PI) / 180);
  ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  dropCanvas(canvas);
  return out;
}
