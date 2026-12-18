"use client";

import { useEffect, useState } from "react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist";
import { fetchPdfData, loadPdfJs } from "./pdfjs";

/** Width and height of a page in PDF points. */
export interface PageSize {
  width: number;
  height: number;
}

export interface LoadedPdf {
  pdf: PDFDocumentProxy;
  sizes: PageSize[];
}

/** Opens a PDF and measures every page up front, so the scroll height is right from the start. */
export function usePdf(docId: string): { data: LoadedPdf | null; failed: boolean } {
  const [data, setData] = useState<LoadedPdf | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let task: PDFDocumentLoadingTask | undefined;

    (async () => {
      const [pdfjs, bytes] = await Promise.all([
        loadPdfJs(),
        fetchPdfData(docId, controller.signal),
      ]);
      controller.signal.throwIfAborted();
      task = pdfjs.getDocument({ data: bytes });
      const pdf = await task.promise;
      const sizes = await Promise.all(
        Array.from({ length: pdf.numPages }, async (_, i) => {
          const { width, height } = (await pdf.getPage(i + 1)).getViewport({ scale: 1 });
          return { width, height };
        }),
      );
      controller.signal.throwIfAborted();
      setData({ pdf, sizes });
    })().catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });

    return () => {
      controller.abort();
      setData(null);
      setFailed(false);
      void task?.destroy();
    };
  }, [docId]);

  return { data, failed };
}
