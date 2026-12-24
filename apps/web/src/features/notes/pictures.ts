import type { Database, FileStore } from '@uninote/core';
import type { LoadPicture } from './views';

const PREFIX = 'uninote:files/';
const SHOWN = /^image\/(png|jpeg|gif|webp|avif|bmp|svg\+xml|heic|heif)$/;

/** Loads pictures for one open note, and lets go of them all when it closes. */
export function pictureLoader(db: Database, files: FileStore): { load: LoadPicture; done: () => void } {
  const urls = new Map<string, Promise<string | null>>();
  const open = async (src: string): Promise<string | null> => {
    if (/^data:image\/(png|jpeg|gif|webp);base64,/.test(src)) return src;
    if (!src.startsWith(PREFIX)) return null;
    const file = await db.files.get(src.slice(PREFIX.length));
    const blob = file && SHOWN.test(file.mime) && (await files.read(file));
    return blob ? URL.createObjectURL(blob) : null;
  };
  return {
    load(src) {
      const found = urls.get(src) ?? open(src).catch(() => null);
      urls.set(src, found);
      return found;
    },
    done() {
      for (const url of urls.values()) void url.then((u) => u?.startsWith('blob:') && URL.revokeObjectURL(u));
      urls.clear();
    },
  };
}

/** Keeps a picture and returns the address a note uses for it. */
export async function keepPicture(files: FileStore, picture: File): Promise<string> {
  const { file } = await files.add(picture, picture.name);
  return PREFIX + file.id;
}

const ITEM = /^uninote:items\/([\w-]+)(?:\?(.*))?$/;
/** Links between notes are `uninote:items/<id>`, so they work wherever the app is. */
export const itemHref = (id: string) => `uninote:items/${id}`;
export function inAppPath(href: string): string | null {
  const found = ITEM.exec(href);
  return found ? `/items/${found[1]}${found[2] ? `?${found[2]}` : ''}` : null;
}
