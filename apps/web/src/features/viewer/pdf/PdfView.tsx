import { Button, TextField } from '@uninote/ui';
import { useEffect, useRef, useState } from 'react';
import type { PDFViewer } from 'pdfjs-dist/legacy/web/pdf_viewer.mjs';
import 'pdfjs-dist/legacy/web/pdf_viewer.css';
import { hostOverlays } from '../overlay';
import { Problem, Waiting } from '../Problem';
import type { ViewerProps } from '../types';
import { usePinch } from '../usePinch';
import styles from '../viewer.module.css';

type Ask = { reply: (password: string) => void; wrong: boolean };

export default function PdfView({ blob, target, bar, onDownload }: ViewerProps) {
  const area = useRef<HTMLDivElement>(null);
  const viewer = useRef<PDFViewer | null>(null);
  const show = useRef<((t: ViewerProps['target']) => void) | null>(null);
  const [state, setState] = useState<'opening' | 'open' | 'broken'>('opening');
  const [ask, setAsk] = useState<Ask | null>(null);
  const first = useRef(target);
  usePinch(area, (scaleFactor, origin) => viewer.current?.updateScale({ scaleFactor, origin, drawingDelay: 300 }));

  useEffect(() => {
    let stopped = false;
    const undo: (() => void)[] = [];
    setState('opening');
    void (async () => {
      const { openPdf } = await import('./open');
      // This part looks for the first on the window, so it can only load after it.
      const kit = await import('pdfjs-dist/legacy/web/pdf_viewer.mjs');
      if (stopped) return;
      const worker = new Worker(new URL('./pdf.worker.ts', import.meta.url), { type: 'module' });
      undo.push(() => worker.terminate());
      const { task, transport } = await openPdf(blob, worker);
      undo.push(() => {
        transport.abort();
        void task.destroy();
      });
      task.onPassword = (reply: (password: string) => void, reason: number) => !stopped && setAsk({ reply, wrong: reason === 2 });
      const doc = await task.promise;
      if (stopped) return;
      setAsk(null);

      const eventBus = new kit.EventBus();
      const linkService = new kit.PDFLinkService({ eventBus, externalLinkTarget: 2, externalLinkRel: 'noopener noreferrer nofollow' });
      const findController = new kit.PDFFindController({ eventBus, linkService });
      const pdf = new kit.PDFViewer({
        container: area.current!, eventBus, linkService, findController,
        // Links can be pressed. Forms, scripts and editing stay off.
        annotationMode: 1, annotationEditorMode: -1, textLayerMode: 1, removePageBorders: true,
      });
      viewer.current = pdf;
      linkService.setViewer(pdf);
      undo.push(() => {
        viewer.current = null;
        show.current = null;
        pdf.setDocument(null as never);
        linkService.setDocument(null);
      });

      // 100% is the size it opened at, which fits the window.
      let opened = 1;
      const fitted = () => {
        opened = pdf.currentScale;
        bar.size(100);
      };
      const look = (query: string, step: -1 | 0 | 1, highlightAll = true) =>
        eventBus.dispatch('find', {
          source: pdf, type: step ? 'again' : '', query, caseSensitive: false, entireWord: false, highlightAll, findPrevious: step < 0, matchDiacritics: false,
        });
      const goTo = (page: number) => pdf.scrollPageIntoView({ pageNumber: Math.min(doc.numPages, Math.max(1, page)) });
      show.current = (t) => {
        eventBus.dispatch('findbarclose', { source: pdf });
        if (t.page) goTo(t.page);
        if (t.text) look(t.text, 0, false);
      };
      eventBus.on('pagesinit', () => {
        pdf.currentScaleValue = 'auto';
        fitted();
        setState('open');
        const overlay = hostOverlays({
          area: area.current!, unit: 'page', elements: Array.from({ length: doc.numPages }, (_, i) => pdf.getPageView(i).div as HTMLElement),
          sizeOf: async (n) => {
            const { width, height } = (await doc.getPage(n)).getViewport({ scale: 1 });
            return { width, height };
          },
        });
        undo.push(overlay.close);
        bar.ready({
          unit: 'page', total: doc.numPages, goTo, find: look, overlay: overlay.pages,
          endFind: () => eventBus.dispatch('findbarclose', { source: pdf }),
          zoom: (by) => (by ? pdf.updateScale({ scaleFactor: by, drawingDelay: 200 }) : (pdf.currentScaleValue = 'auto')),
        });
        show.current?.(first.current);
      });
      eventBus.on('pagechanging', (e: { pageNumber: number }) => bar.page(e.pageNumber));
      eventBus.on('scalechanging', (e: { scale: number }) => bar.size(Math.round((e.scale / opened) * 100)));
      const count = (e: { matchesCount?: { current: number; total: number } }) => e.matchesCount && bar.found({ at: e.matchesCount.current, count: e.matchesCount.total });
      eventBus.on('updatefindmatchescount', count);
      eventBus.on('updatefindcontrolstate', count);
      // Turning a phone, or opening a note beside it, changes the width. Stay fitted if it was.
      let width = area.current!.clientWidth;
      const resized = new ResizeObserver(() => {
        const now = area.current?.clientWidth ?? 0;
        if (!now || now === width) return;
        width = now;
        if (pdf.currentScaleValue === 'auto' && pdf.pagesCount) {
          pdf.currentScaleValue = 'auto';
          fitted();
        }
        pdf.update();
      });
      resized.observe(area.current!);
      undo.push(() => resized.disconnect());
      pdf.setDocument(doc);
      linkService.setDocument(doc);
    })().catch((error) => {
      if (stopped) return;
      console.warn('This PDF could not be opened.', error);
      setState('broken');
    });
    return () => {
      stopped = true;
      for (const step of undo.reverse()) step();
    };
  }, [blob, bar]);

  useEffect(() => {
    // The first one is shown when the pages are ready.
    if (first.current === target) return;
    first.current = target;
    show.current?.(target);
  }, [target]);

  if (state === 'broken') return <Problem onDownload={onDownload}>This PDF is damaged or is not really a PDF.</Problem>;
  return (
    <>
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <div ref={area} className={styles.pdf} tabIndex={0} role="region" aria-label="Document"><div className="pdfViewer" /></div>
      {ask ? <Password ask={ask} onSent={() => setAsk(null)} /> : state === 'opening' && <Waiting />}
    </>
  );
}

function Password({ ask, onSent }: { ask: Ask; onSent: () => void }) {
  const [password, setPassword] = useState('');
  return (
    <form
      className={styles.password}
      onSubmit={(e) => {
        e.preventDefault();
        onSent();
        ask.reply(password);
      }}
    >
      <h2>This PDF needs a password</h2>
      <TextField
        label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off"
        error={ask.wrong ? 'That was not it. Try again.' : null} hint="It is used once to open the file, and not kept."
      />
      <Button type="submit" variant="primary">Open</Button>
    </form>
  );
}
