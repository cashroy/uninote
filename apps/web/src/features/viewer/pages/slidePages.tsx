import { dropCanvas, makeCanvas } from '@uninote/ink';
import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import type { OfficeReply } from '../office/office.worker';
import type { SlideDeck } from '../office/slides';
import { OneSlide } from '../office/SlidesView';
import { drawElement } from './drawElement';
import { type DocumentPages, LockedDocument } from './types';

/** Laid out this wide, in pixels, out of sight. Everything on a slide is a share of its width. */
const WIDTH = 1080;
const KEEP = 3;

function read(blob: Blob): Promise<SlideDeck> {
  const worker = new Worker(new URL('../office/office.worker.ts', import.meta.url), { type: 'module' });
  return new Promise<SlideDeck>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Opening took too long')), 45_000);
    worker.onerror = () => reject(new Error('The slides could not be read'));
    worker.onmessage = ({ data }: MessageEvent<OfficeReply>) => {
      clearTimeout(timer);
      if ('model' in data) resolve(data.model as SlideDeck);
      else reject(data.problem === 'locked' ? new LockedDocument() : new Error('The slides could not be read'));
    };
    worker.postMessage({ blob, format: 'slides' });
  }).finally(() => worker.terminate());
}

/** Slides are laid out by the browser, as in the viewer, and then drawn from where everything landed. */
export async function openSlidePages(blob: Blob): Promise<DocumentPages> {
  const deck = await read(blob);
  const urls = Object.fromEntries(Object.entries(deck.images).map(([path, image]) => [path, URL.createObjectURL(image)]));
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.inert = true;
  host.style.cssText = `position:fixed;left:-20000px;top:0;width:${WIDTH}px;pointer-events:none`;
  document.body.append(host);
  const laid = new Map<number, { root: Root; box: HTMLElement; ready: Promise<HTMLElement> }>();
  const drop = (n: number) => {
    const old = laid.get(n);
    laid.delete(n);
    old?.root.unmount();
    old?.box.remove();
  };
  const lay = (n: number) => {
    const known = laid.get(n);
    if (known) return known.ready;
    const box = host.appendChild(document.createElement('div'));
    const root = createRoot(box);
    const ready = (async () => {
      // Not while React is busy with the screen, which may be what asked.
      await Promise.resolve();
      flushSync(() => root.render(<OneSlide slide={deck.slides[n - 1]!} number={n} ratio={deck.ratio} urls={urls} />));
      const paper = box.querySelector<HTMLElement>('[data-paper]')!;
      await Promise.all([...paper.querySelectorAll('img')].map((i) => i.decode().catch(() => undefined)));
      // Formulas are drawn by a part that loads on its own.
      for (let i = 0; i < 40 && paper.querySelector('[data-tex]:not(:has(.katex)):not(.math-error)'); i++) await new Promise((r) => setTimeout(r, 50));
      await document.fonts.ready;
      return paper;
    })();
    laid.set(n, { root, box, ready });
    if (laid.size > KEEP) drop([...laid.keys()].find((k) => k !== n)!);
    return ready;
  };
  return {
    unit: 'slide', sizes: deck.slides.map(() => deck.size),
    async picture(n, area, scale, { signal, hold } = {}) {
      const paper = await lay(n);
      while (hold?.() && !signal?.aborted) await new Promise((r) => setTimeout(r, 60));
      if (signal?.aborted || !paper.isConnected) return null;
      const canvas = makeCanvas(area.width * scale, area.height * scale);
      const ctx = canvas.getContext('2d')!;
      // From the size it was laid out at to points, then to pixels.
      const k = (deck.size.width / paper.getBoundingClientRect().width) * scale;
      ctx.setTransform(k, 0, 0, k, -area.x * scale, -area.y * scale);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, WIDTH, WIDTH * 10);
      try {
        drawElement(ctx, paper);
      } catch (error) {
        dropCanvas(canvas);
        throw error;
      }
      return canvas;
    },
    close() {
      for (const n of [...laid.keys()]) drop(n);
      host.remove();
      for (const url of Object.values(urls)) URL.revokeObjectURL(url);
    },
  };
}
