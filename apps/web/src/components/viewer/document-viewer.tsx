"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";
import { ChevronDown, ChevronUp, Minus, Plus } from "lucide-react";
import type { Document } from "@/lib/hooks/use-documents";
import { scrollToElement, type ViewerTarget } from "@/lib/viewer/highlight";
import { PdfPages } from "./pdf-pages";
import { TextPages } from "./text-pages";

const ZOOM_STEP = 1.25;
const ZOOM_MIN = 0.5;
const ZOOM_MAX = 3;
const PAGE_BORDERS = 2;

interface ViewerButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
}

export function ViewerButton({ label, ...props }: ViewerButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-neutral-500 transition-colors duration-150 hover:bg-neutral-100 hover:text-neutral-950 disabled:pointer-events-none disabled:opacity-30"
      {...props}
    />
  );
}

interface DocumentViewerProps {
  doc: Document;
  target: ViewerTarget | null;
  /** Called when a quote turns out to be on another page than its target says. Must be stable. */
  onPageFound: (target: ViewerTarget, page: number) => void;
  /** Shown before the file name, e.g. a back link. */
  leading?: ReactNode;
  /** Shown at the end of the header, e.g. a close or collapse button. */
  trailing?: ReactNode;
}

export function DocumentViewer({
  doc,
  target,
  onPageFound,
  leading,
  trailing,
}: DocumentViewerProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [pageCount, setPageCount] = useState(0);
  const [page, setPage] = useState(1);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.floor(entry.contentRect.width) - PAGE_BORDERS);
    });
    observer.observe(scroller);
    return () => observer.disconnect();
  }, []);

  const trackPage = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller || pageCount === 0) return;
    const { scrollTop, scrollHeight, clientHeight } = scroller;
    if (scrollTop > 0 && scrollTop + clientHeight >= scrollHeight - 2) {
      setPage(pageCount);
      return;
    }
    const middle = scroller.getBoundingClientRect().top + clientHeight / 2;
    let current = 1;
    for (const el of scroller.querySelectorAll<HTMLElement>("[data-page]")) {
      if (el.getBoundingClientRect().top > middle) break;
      current = Number(el.dataset.page);
    }
    setPage(current);
  }, [pageCount]);

  const goTo = (n: number) => {
    const scroller = scrollerRef.current;
    const el = scroller?.querySelector(`[data-page="${n}"]`);
    if (scroller && el) scrollToElement(scroller, el);
  };

  const zoomBy = (factor: number) =>
    setZoom((z) => {
      const next = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z * factor));
      return Math.abs(next - 1) < 0.01 ? 1 : next;
    });

  const pagesProps = { width, zoom, target, scrollerRef, onPageCount: setPageCount };

  return (
    <div className="flex h-full min-w-0 flex-col bg-white">
      <header className="flex h-14 shrink-0 items-center gap-1 border-b border-neutral-200 px-3">
        {leading}
        <h1
          title={doc.fileName}
          className="min-w-0 flex-1 truncate px-1 text-sm font-medium text-neutral-950"
        >
          {doc.fileName}
        </h1>

        <ViewerButton label="Previous page" disabled={page <= 1} onClick={() => goTo(page - 1)}>
          <ChevronUp size={16} strokeWidth={1.75} aria-hidden />
        </ViewerButton>
        <span className="shrink-0 text-xs whitespace-nowrap text-neutral-500 tabular-nums">
          {pageCount > 0 ? `Page ${page} / ${pageCount}` : "Page –"}
        </span>
        <ViewerButton label="Next page" disabled={page >= pageCount} onClick={() => goTo(page + 1)}>
          <ChevronDown size={16} strokeWidth={1.75} aria-hidden />
        </ViewerButton>

        <span className="mx-1 h-4 w-px shrink-0 bg-neutral-200" aria-hidden />

        <ViewerButton
          label="Zoom out"
          disabled={zoom <= ZOOM_MIN}
          onClick={() => zoomBy(1 / ZOOM_STEP)}
        >
          <Minus size={16} strokeWidth={1.75} aria-hidden />
        </ViewerButton>
        <button
          type="button"
          onClick={() => setZoom(1)}
          title="Fit width"
          className="hidden w-10 shrink-0 cursor-pointer text-center text-xs text-neutral-500 tabular-nums transition-colors duration-150 hover:text-neutral-950 sm:block"
        >
          {zoom === 1 ? "Fit" : `${Math.round(zoom * 100)}%`}
        </button>
        <ViewerButton label="Zoom in" disabled={zoom >= ZOOM_MAX} onClick={() => zoomBy(ZOOM_STEP)}>
          <Plus size={16} strokeWidth={1.75} aria-hidden />
        </ViewerButton>
        {trailing}
      </header>

      <div
        ref={scrollerRef}
        onScroll={trackPage}
        tabIndex={0}
        role="region"
        aria-label="Document pages"
        className="min-h-0 flex-1 overflow-auto bg-neutral-50 p-4 outline-none [scrollbar-gutter:stable]"
      >
        <div className="flex min-h-full w-fit min-w-full flex-col gap-4">
          {doc.sourceType === "pdf" ? (
            <PdfPages docId={doc.id} onPageFound={onPageFound} {...pagesProps} />
          ) : (
            <TextPages doc={doc} {...pagesProps} />
          )}
        </div>
      </div>
    </div>
  );
}
