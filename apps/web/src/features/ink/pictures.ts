import type { Database, FileStore } from '@uninote/core';
import type { PageDoc, PdfPicture } from '@uninote/ink';

/** Bigger than any screen shows it on a page. */
const LONGEST = 2400;

/**
 * Get a chosen picture ready for a page: turned the right way up, no larger than needed, and without
 * the place and time a camera writes inside. Throws when the browser cannot read it.
 */
export async function preparePicture(file: Blob): Promise<{ blob: Blob; width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  const k = Math.min(1, LONGEST / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [Math.max(1, Math.round(bitmap.width * k)), Math.max(1, Math.round(bitmap.height * k))];
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const { width, height } = canvas;
  let seeThrough = false;
  if (!/jpe?g|heic/i.test(file.type)) {
    const { data } = ctx.getImageData(0, 0, width, height);
    for (let i = 3; i < data.length && !seeThrough; i += 4) seeThrough = data[i]! < 250;
  }
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, seeThrough ? 'image/png' : 'image/jpeg', 0.86));
  canvas.width = canvas.height = 1;
  if (!blob) throw new Error('The picture could not be prepared.');
  return { blob, width, height };
}

/** The pictures on the pages that are open, decoded once each. */
export class PictureBox {
  readonly map = new Map<string, ImageBitmap>();
  private readonly asked = new Set<string>();
  private readonly db: Database;
  private readonly files: FileStore;
  private stopped = false;
  onArrive: (() => void) | null = null;

  constructor(db: Database, files: FileStore) {
    this.db = db;
    this.files = files;
  }

  /** Fetch whatever a page needs. Returns when all that are on this device are ready. */
  async need(doc: PageDoc): Promise<void> {
    const wanted = new Set(doc.all().flatMap((e) => (e.kind === 'image' && !this.asked.has(e.file) ? [e.file] : [])));
    if (!wanted.size) return;
    for (const id of wanted) this.asked.add(id);
    await Promise.all([...wanted].map(async (id) => {
      const blob = await this.read(id);
      const bitmap = blob && (await createImageBitmap(blob).catch(() => null));
      if (!bitmap) {
        // Sync may still bring it, so ask again next time.
        this.asked.delete(id);
        return;
      }
      if (this.stopped) return bitmap.close();
      this.map.set(id, bitmap);
    }));
    this.onArrive?.();
  }
  async read(id: string): Promise<Blob | undefined> {
    const record = await this.db.files.get(id);
    return record && this.files.read(record);
  }
  close() {
    this.stopped = true;
    for (const b of this.map.values()) b.close();
    this.map.clear();
  }
}

/** A picture in the form a PDF holds. Photos go in exactly as they are stored. */
export async function pictureForPdf(blob: Blob): Promise<PdfPicture | null> {
  const bitmap = await createImageBitmap(blob).catch(() => null);
  if (!bitmap) return null;
  const { width, height } = bitmap;
  if (blob.type === 'image/jpeg') {
    bitmap.close();
    return { width, height, jpeg: new Uint8Array(await blob.arrayBuffer()) };
  }
  const ctx = new OffscreenCanvas(width, height).getContext('2d')!;
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return { width, height, rgba: ctx.getImageData(0, 0, width, height).data };
}
