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

/**
 * The contents of a picture on a page, downloaded when it is only in Drive. Undefined when it cannot be had now.
 * A page still shows a picture whose file was deleted on another device, so deleted records count.
 */
export async function openPicture(db: Database, files: FileStore, id: string): Promise<Blob | undefined> {
  const record = await db.files.get(id, { deleted: 'include' });
  return record && files.open(record).catch(() => undefined);
}

/** The pictures on the pages that are open, decoded once each. */
export class PictureBox {
  readonly map = new Map<string, ImageBitmap>();
  /** Asked for and could not be had: no connection, or another device has not sent it yet. */
  private readonly missing = new Set<string>();
  private readonly loading = new Map<string, Promise<void>>();
  private readonly db: Database;
  private readonly files: FileStore;
  private stopped = false;
  onArrive: (() => void) | null = null;

  constructor(db: Database, files: FileStore) {
    this.db = db;
    this.files = files;
  }

  /** Fetch whatever a page needs. Each picture appears as it arrives. */
  need(doc: PageDoc) {
    for (const e of doc.all()) if (e.kind === 'image') void this.get(e.file);
  }
  /** Try again for the ones that could not be had. */
  retry() {
    for (const id of this.missing) void this.get(id);
  }
  get(id: string): Promise<void> {
    if (this.stopped || this.map.has(id)) return Promise.resolve();
    const now = this.loading.get(id) ?? this.load(id).finally(() => this.loading.delete(id));
    this.loading.set(id, now);
    return now;
  }
  private async load(id: string) {
    this.missing.add(id);
    const blob = await openPicture(this.db, this.files, id);
    const bitmap = blob && (await createImageBitmap(blob).catch(() => null));
    if (!bitmap) return;
    if (this.stopped) return bitmap.close();
    this.missing.delete(id);
    this.map.set(id, bitmap);
    this.onArrive?.();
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
