"use client";

import { useEffect, useMemo, useRef, type RefObject } from "react";
import { useDocumentText, type Document } from "@/lib/hooks/use-documents";
import { flashBorder, scrollToElement, showQuote, type ViewerTarget } from "@/lib/viewer/highlight";
import { splitIntoSheets } from "@/lib/viewer/sheets";
import { SheetSkeleton, ViewerMessage } from "./viewer-message";

/** A4 at 96 pixels per inch. */
const A4_WIDTH = 794;
const A4_RATIO = 297 / 210;

interface TextPagesProps {
  doc: Document;
  width: number;
  zoom: number;
  target: ViewerTarget | null;
  scrollerRef: RefObject<HTMLDivElement | null>;
  onPageCount: (count: number) => void;
}

/** Shows documents without a fixed layout (DOCX, TXT) as plain text on paper-sized sheets. */
export function TextPages({ doc, width, zoom, target, scrollerRef, onPageCount }: TextPagesProps) {
  const { data: pages, isError } = useDocumentText(doc);
  const rootRef = useRef<HTMLDivElement>(null);
  const sheets = useMemo(() => pages?.flatMap((p) => splitIntoSheets(p.text)), [pages]);
  const laidOut = !!sheets && width > 0;

  useEffect(() => {
    if (sheets) onPageCount(sheets.length);
  }, [sheets, onPageCount]);

  useEffect(() => {
    const root = rootRef.current;
    const scroller = scrollerRef.current;
    if (!laidOut || !target || !root || !scroller) return;
    const undo = showQuote(root, scroller, target.quote);
    const first = root.firstElementChild;
    if (!undo && first) {
      scrollToElement(scroller, first);
      flashBorder(first);
    }
    return () => undo?.();
  }, [laidOut, target, scrollerRef]);

  if (isError) return <ViewerMessage>This document could not be displayed.</ViewerMessage>;
  if (!laidOut) return <SheetSkeleton />;
  if (sheets.length === 0) return <ViewerMessage>This document has no text.</ViewerMessage>;

  const sheetWidth = Math.floor(Math.min(A4_WIDTH, width) * zoom);

  return (
    <div ref={rootRef} className="mx-auto flex flex-col gap-4">
      {sheets.map((text, i) => (
        <div
          key={i}
          data-page={i + 1}
          role="group"
          aria-label={`Page ${i + 1}`}
          className="border border-neutral-200 bg-white leading-relaxed break-words whitespace-pre-wrap text-neutral-950"
          style={{
            width: sheetWidth,
            minHeight: sheetWidth * A4_RATIO,
            padding: sheetWidth * 0.08,
            fontSize: 14 * zoom,
          }}
        >
          {text}
        </div>
      ))}
    </div>
  );
}
