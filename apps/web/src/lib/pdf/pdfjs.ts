type PdfJs = typeof import("pdfjs-dist");

let loading: Promise<PdfJs> | null = null;

/** Loads pdf.js on first use only, so it never reaches the server bundle or the initial page load. */
export function loadPdfJs(): Promise<PdfJs> {
  loading ??= import("pdfjs-dist").then((pdfjs) => {
    // Emitted as a static asset, so the already-minified worker is not bundled a second time.
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/build/pdf.worker.min.mjs",
      import.meta.url,
    ).toString();
    return pdfjs;
  });
  return loading;
}

export async function fetchPdfData(docId: string, signal?: AbortSignal): Promise<Uint8Array> {
  const res = await fetch(`/api/v1/documents/${docId}/file`, { credentials: "include", signal });
  if (!res.ok) throw new Error(`Could not load the file (${res.status})`);
  return new Uint8Array(await res.arrayBuffer());
}
