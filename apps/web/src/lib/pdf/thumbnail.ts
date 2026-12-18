import { fetchPdfData, loadPdfJs } from "./pdfjs";
import { enqueueRender } from "./render-queue";
import { readThumbnail, writeThumbnail } from "./thumbnail-store";

/** Pixel width of the rendered image; sharp at the largest tile size on a 2x screen. */
const RENDER_WIDTH = 480;

const urls = new Map<string, string>();
const pending = new Map<string, Promise<string>>();

async function renderFirstPage(docId: string): Promise<Blob> {
  const data = await fetchPdfData(docId);
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument({ data });
  try {
    const pdf = await task.promise;
    const page = await pdf.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: RENDER_WIDTH / base.width });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({ canvas, viewport }).promise;
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("Could not encode the page"))),
        "image/webp",
        0.85,
      ),
    );
  } finally {
    await task.destroy();
  }
}

/**
 * Returns an object URL for page 1 of a PDF. Looks in memory, then IndexedDB, and only then
 * downloads and renders the file. `updatedAt` is part of the key, so a re-processed document gets
 * a fresh thumbnail.
 */
export function getPdfThumbnail(docId: string, updatedAt: string): Promise<string> {
  const key = `${docId}:${updatedAt}`;
  const cached = urls.get(key);
  if (cached) return Promise.resolve(cached);
  const inFlight = pending.get(key);
  if (inFlight) return inFlight;

  const work = (async () => {
    const blob =
      (await readThumbnail(key)) ??
      (await enqueueRender(async () => {
        const rendered = await renderFirstPage(docId);
        await writeThumbnail(docId, key, rendered);
        return rendered;
      }));
    const url = URL.createObjectURL(blob);
    urls.set(key, url);
    return url;
  })().finally(() => pending.delete(key));

  pending.set(key, work);
  return work;
}
