import { unzipSync } from 'fflate';
import { child, elements, parseXml, type Xml } from './xml';

/** Unpacked sizes, so a small file cannot unpack into something that fills the device's memory. */
const MAX_PART = 80e6;
const MAX_TOTAL = 400e6;

export class LockedError extends Error {}

const IMAGE_TYPES: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml',
};

export interface Relation {
  type: string;
  target: string;
  external: boolean;
}

/** The parts inside a Word, PowerPoint or Excel file. */
export class OfficePackage {
  private readonly bytes: Uint8Array;
  private readonly decoder = new TextDecoder();
  private used = 0;

  constructor(bytes: Uint8Array) {
    // The old Office container. Password-protected files use it too, whatever their name says.
    if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new LockedError('This file is locked with a password.');
    if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error('This is not a valid Office file.');
    this.bytes = bytes;
  }

  read(path: string): Uint8Array | undefined {
    const wanted = path.toLowerCase();
    const found = unzipSync(this.bytes, {
      filter: (file) => {
        if (file.name.toLowerCase() !== wanted) return false;
        this.used += file.originalSize;
        if (file.originalSize > MAX_PART || this.used > MAX_TOTAL) throw new Error('This file unpacks to more than can be opened safely.');
        return true;
      },
    });
    return Object.values(found)[0];
  }

  xml(path: string): Xml | undefined {
    const bytes = this.read(path);
    return bytes && parseXml(this.decoder.decode(bytes));
  }

  image(path: string): Blob | undefined {
    const type = IMAGE_TYPES[path.split('.').pop()!.toLowerCase()];
    const bytes = type && this.read(path);
    return bytes ? new Blob([bytes as BlobPart], { type }) : undefined;
  }

  /** What a part links to, by id. Targets are full paths inside the file. */
  relations(path: string): Map<string, Relation> {
    const slash = path.lastIndexOf('/') + 1;
    const xml = this.xml(`${path.slice(0, slash)}_rels/${path.slice(slash)}.rels`);
    return new Map(
      elements(child(xml, 'Relationships'), 'Relationship').map((r) => {
        const external = r.attrs.TargetMode === 'External';
        return [
          r.attrs.Id ?? '',
          {
            type: (r.attrs.Type ?? '').split('/').pop()!,
            target: external ? (r.attrs.Target ?? '') : resolve(path.slice(0, slash), r.attrs.Target ?? ''),
            external,
          },
        ];
      }),
    );
  }

  /** The main part: `word/document.xml` or whatever this file calls it. */
  main(): string {
    const found = [...this.relations('').values()].find((r) => r.type === 'officeDocument');
    if (!found) throw new Error('This is not a valid Office file.');
    return found.target;
  }
}

function resolve(folder: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const out = folder.split('/').filter(Boolean);
  for (const step of target.split('/')) {
    if (step === '..') out.pop();
    else if (step && step !== '.') out.push(step);
  }
  return out.join('/');
}

/** Only web and mail links from a document can be followed, and only when pressed. */
export const safeLink = (url: string | undefined): string | undefined => (url && /^(https?:|mailto:)/i.test(url) ? url : undefined);
