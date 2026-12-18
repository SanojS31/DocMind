"use client";

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { usePdf } from "@/lib/pdf/use-pdf";
import { flashBorder, scrollToElement, type ViewerTarget } from "@/lib/viewer/highlight";
import { findQuote } from "@/lib/viewer/quote-match";
import { PdfPage } from "./pdf-page";
import { SheetSkeleton, ViewerMessage } from "./viewer-message";

const REDRAW_DELAY_MS = 150;

/** The page that really holds the quote: a citation may only know the page its passage starts on. */
async function locateQuote(
  pdf: PDFDocumentProxy,
  page: number,
  quote: string,
): Promise<number | null> {
  for (const candidate of [page, page + 1, page - 1]) {
    if (candidate < 1 || candidate > pdf.numPages) continue;
    const { items } = await (await pdf.getPage(candidate)).getTextContent();
    const texts = items.flatMap((item) => ("str" in item ? [item.str] : []));
    if (findQuote(texts, quote).length > 0) return candidate;
  }
  return null;
}

/** Follows `value` once it has been stable for a moment. */
function useSettledValue(value: number): number {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), REDRAW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [value]);
  // Zero means nothing has been drawn yet, so there is nothing to wait for.
  return settled > 0 ? settled : value;
}

interface PdfPagesProps {
  docId: string;
  width: number;
  zoom: number;
  target: ViewerTarget | null;
  scrollerRef: RefObject<HTMLDivElement | null>;
  onPageCount: (count: number) => void;
  /** Called when the quote turns out to be on another page than `target.page`. Must be stable. */
  onPageFound: (target: ViewerTarget, page: number) => void;
}

export function PdfPages({
  docId,
  width,
  zoom,
  target,
  scrollerRef,
  onPageCount,
  onPageFound,
}: PdfPagesProps) {
  const { data, failed } = usePdf(docId);
  const [highlight, setHighlight] = useState<ViewerTarget | null>(null);
  const settledRef = useRef<number | null>(null);

  const widest = data ? data.sizes.reduce((max, s) => Math.max(max, s.width), 0) : 0;
  const scale = widest > 0 && width > 0 ? (width / widest) * zoom : 0;
  const drawScale = useSettledValue(scale);
  const laidOut = scale > 0;

  useEffect(() => {
    if (data) onPageCount(data.pdf.numPages);
  }, [data, onPageCount]);

  const lastScale = useRef(scale);
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (scroller && lastScale.current > 0 && scale > 0) {
      scroller.scrollTop *= scale / lastScale.current;
    }
    lastScale.current = scale;
  }, [scale, scrollerRef]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!data || !laidOut || !target || !scroller) return;
    let cancelled = false;
    const page = Math.min(Math.max(target.page ?? 1, 1), data.pdf.numPages);

    void locateQuote(data.pdf, page, target.quote)
      .catch(() => null)
      .then((found) => {
        const el = scroller.querySelector(`[data-page="${found ?? page}"]`);
        if (cancelled || !el) return;
        if (found === null) {
          setHighlight(null);
          scrollToElement(scroller, el);
          flashBorder(el);
          return;
        }
        // Only pages near the viewport have text to mark, so jump to a distant one first.
        const view = scroller.getBoundingClientRect();
        const rect = el.getBoundingClientRect();
        if (rect.top > view.bottom + view.height / 2 || rect.bottom < view.top - view.height / 2) {
          scrollToElement(scroller, el, { smooth: false });
        }
        setHighlight({ ...target, page: found });
        if (found !== target.page) onPageFound(target, found);
      });

    return () => {
      cancelled = true;
    };
  }, [data, laidOut, target, scrollerRef, onPageFound]);

  if (failed) return <ViewerMessage>This document could not be displayed.</ViewerMessage>;
  if (!data || !laidOut) return <SheetSkeleton />;

  return data.sizes.map((size, i) => (
    <PdfPage
      key={i}
      pdf={data.pdf}
      pageNumber={i + 1}
      size={size}
      scale={scale}
      drawScale={drawScale}
      scrollerRef={scrollerRef}
      highlight={highlight?.page === i + 1 ? highlight : null}
      settledRef={settledRef}
    />
  ));
}
