import { getDocument, PDFDataRangeTransport, PDFWorker, type PDFDocumentLoadingTask } from 'pdfjs-dist/legacy/build/pdf.mjs';

// Character maps, stand-in fonts and image decoders, each fetched from our own address when a file needs it.
const urls = (all: Record<string, string>) => new Map(Object.entries(all).map(([path, url]) => [path.split('/').pop()!, url]));
const HELPERS: Record<string, Map<string, string>> = {
  cMapUrl: urls(import.meta.glob<string>('../../../../../../node_modules/pdfjs-dist/cmaps/*.bcmap', { query: '?url&no-inline', import: 'default', eager: true })),
  standardFontDataUrl: urls(import.meta.glob<string>('../../../../../../node_modules/pdfjs-dist/standard_fonts/*.{pfb,ttf}', { query: '?url&no-inline', import: 'default', eager: true })),
  wasmUrl: urls(import.meta.glob<string>('../../../../../../node_modules/pdfjs-dist/wasm/{jbig2,openjpeg,qcms_bg}.wasm', { query: '?url&no-inline', import: 'default', eager: true })),
};

class Helpers {
  async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
    const url = HELPERS[kind]?.get(filename);
    if (!url) throw new Error(`Missing ${filename}`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not load ${filename}`);
    return new Uint8Array(await response.arrayBuffer());
  }
}

/** Hands PDF.js the parts of the file it asks for, so a large one is never all in memory. */
class BlobTransport extends PDFDataRangeTransport {
  private stopped = false;
  private readonly blob: Blob;
  constructor(blob: Blob) {
    super(blob.size, null);
    this.blob = blob;
  }
  override requestDataRange(begin: number, end: number) {
    void this.blob.slice(begin, end).arrayBuffer().then((data) => !this.stopped && this.onDataRange(begin, new Uint8Array(data)));
  }
  override abort() {
    this.stopped = true;
  }
}

/** Opens a PDF with nothing in it able to run a script or reach the network. */
export async function openPdf(blob: Blob, port?: Worker): Promise<{ task: PDFDocumentLoadingTask; transport: PDFDataRangeTransport }> {
  const transport = new BlobTransport(blob);
  const task = getDocument({
    ...(port ? { worker: PDFWorker.create({ port }) } : {}),
    range: transport, rangeChunkSize: 1 << 18, disableAutoFetch: true, disableStream: true,
    BinaryDataFactory: Helpers, cMapUrl: 'c/', cMapPacked: true, standardFontDataUrl: 'f/', wasmUrl: 'w/', useWorkerFetch: false,
    // Reading runs inside a worker of ours already, which PDF.js would warn about.
    verbosity: 0, enableXfa: false, stopAtErrors: false, maxImageSize: 1e8,
  });
  return { task, transport };
}
