"use client";

import { memo, useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import type { PDFDocumentProxy, RenderTask, TextLayer } from "pdfjs-dist";
import { loadPdfJs } from "@/lib/pdf/pdfjs";
import { enqueueRender } from "@/lib/pdf/render-queue";
import type { PageSize } from "@/lib/pdf/use-pdf";
import { showQuote, type ViewerTarget } from "@/lib/viewer/highlight";

/** Canvases above this many pixels fail to draw in some browsers. */
const MAX_CANVAS_PIXELS = 16_000_000;
const NEAR_MARGIN = "800px 0px";

interface PdfPageProps {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  size: PageSize;
  scale: number;
  /** Follows `scale` once it stops changing, so dragging or zooming does not redraw constantly. */
  drawScale: number;
  scrollerRef: RefObject<HTMLDivElement | null>;
  highlight: ViewerTarget | null;
  /** Id of the last highlight that has already faded. */
  settledRef: RefObject<number | null>;
}

export const PdfPage = memo(function PdfPage({
  pdf,
  pageNumber,
  size,
  scale,
  drawScale,
  scrollerRef,
  highlight,
  settledRef,
}: PdfPageProps) {
  const pageRef = useRef<HTMLDivElement>(null);
  const canvasHost = useRef<HTMLDivElement>(null);
  const textHost = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [textReady, setTextReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = pageRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => setNear(entries.at(-1)?.isIntersecting ?? false),
      { root: scrollerRef.current, rootMargin: NEAR_MARGIN },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [scrollerRef]);

  useEffect(() => {
    const host = canvasHost.current;
    if (!near || !host) return;
    let cancelled = false;
    let task: RenderTask | undefined;

    enqueueRender(async () => {
      if (cancelled) return;
      const page = await pdf.getPage(pageNumber);
      if (cancelled) return;
      const area = size.width * size.height * drawScale ** 2;
      const ratio = Math.min(window.devicePixelRatio || 1, Math.sqrt(MAX_CANVAS_PIXELS / area));
      const viewport = page.getViewport({ scale: drawScale * ratio });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.className = "block h-full w-full";
      task = page.render({ canvas, viewport });
      await task.promise;
      // The previous drawing stays visible, stretched, until the new one is complete.
      if (!cancelled) host.replaceChildren(canvas);
    }).catch(() => {
      if (!cancelled) setFailed(true);
    });

    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [near, pdf, pageNumber, size, drawScale]);

  useEffect(() => {
    const host = textHost.current;
    const canvases = canvasHost.current;
    if (!near || !host) return;
    let cancelled = false;
    let layer: TextLayer | undefined;

    (async () => {
      const [pdfjs, page] = await Promise.all([loadPdfJs(), pdf.getPage(pageNumber)]);
      const textContentSource = await page.getTextContent();
      if (cancelled) return;
      const container = document.createElement("div");
      container.className = "textLayer";
      layer = new pdfjs.TextLayer({
        textContentSource,
        container,
        viewport: page.getViewport({ scale: 1 }),
      });
      await layer.render();
      if (cancelled) return;
      host.replaceChildren(container);
      setTextReady(true);
    })().catch(() => {
      // Only selection and highlighting need this layer; the page itself is still shown.
    });

    return () => {
      cancelled = true;
      layer?.cancel();
      host.replaceChildren();
      canvases?.replaceChildren();
      setTextReady(false);
    };
  }, [near, pdf, pageNumber]);

  useEffect(() => {
    const host = textHost.current;
    const scroller = scrollerRef.current;
    if (!textReady || !highlight || !host || !scroller) return;
    const undo = showQuote(host, scroller, highlight.quote, {
      settled: settledRef.current === highlight.id,
      onSettled: () => {
        settledRef.current = highlight.id;
      },
    });
    return () => undo?.();
  }, [textReady, highlight, scrollerRef, settledRef]);

  const style = {
    width: Math.floor(size.width * scale),
    height: Math.floor(size.height * scale),
    "--total-scale-factor": scale,
  } as CSSProperties;

  return (
    <div
      ref={pageRef}
      data-page={pageNumber}
      role="group"
      aria-label={`Page ${pageNumber}`}
      className="relative isolate mx-auto box-content shrink-0 border border-neutral-200 bg-white"
      style={style}
    >
      <div ref={canvasHost} className="absolute inset-0" />
      <div ref={textHost} />
      {failed && (
        <p className="absolute inset-0 flex items-center justify-center text-sm text-neutral-500">
          This page could not be displayed.
        </p>
      )}
    </div>
  );
});
