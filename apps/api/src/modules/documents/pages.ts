import type { DocumentPage } from "@docmind/shared";

export interface StoredChunk {
  chunkIndex: number;
  text: string;
  pageStart: number | null;
  pageEnd: number | null;
}

/** Shorter matches are too likely to be coincidence. */
const MIN_OVERLAP_CHARS = 12;
/** The chunker repeats at most ~120 tokens; this leaves plenty of room. */
const MAX_OVERLAP_CHARS = 2000;

const isSpace = (ch: string | undefined) => ch === undefined || /\s/.test(ch);

function findOverlap(prev: string, next: string): number {
  const anchor = next.slice(0, MIN_OVERLAP_CHARS);
  if (anchor.length < MIN_OVERLAP_CHARS) return 0;
  let from = Math.max(0, prev.length - MAX_OVERLAP_CHARS);
  for (;;) {
    const at = prev.indexOf(anchor, from);
    if (at === -1) return 0;
    const tail = prev.slice(at);
    // The earliest match is the longest overlap. It must start and end on a word boundary.
    if (isSpace(prev[at - 1]) && next.startsWith(tail) && isSpace(next[tail.length])) {
      return tail.length;
    }
    from = at + 1;
  }
}

/**
 * Returns the part of `next` that is not a repeat of the end of `prev`. The chunker starts a chunk
 * with the tail of the previous one, and a chunk that starts inside a table also gets the column
 * names on its first line.
 */
export function stripOverlap(prev: string, next: string): { text: string; overlapped: boolean } {
  const direct = findOverlap(prev, next);
  if (direct > 0) return { text: next.slice(direct), overlapped: true };

  const firstBreak = next.indexOf("\n");
  if (firstBreak > 0) {
    const rest = next.slice(firstBreak + 1);
    const afterHeader = findOverlap(prev, rest);
    if (afterHeader > 0) return { text: rest.slice(afterHeader), overlapped: true };
  }
  return { text: next, overlapped: false };
}

/**
 * Rebuilds readable page text from the stored chunks. A chunk spanning several pages is placed on
 * the first page its new text can be on. Formats without pages come back as a single page 1, and
 * pages with no text (blank or image-only) are left out.
 */
type ChunkLayout = Omit<StoredChunk, "text">;

const byIndex = <T extends ChunkLayout>(chunks: T[]) =>
  [...chunks].sort((a, b) => a.chunkIndex - b.chunkIndex);

/** The page each chunk's new text is placed on, for chunks already in chunk order. */
function assignPages(ordered: ChunkLayout[]): number[] {
  return ordered.map((chunk, i) => {
    const prev = ordered[i - 1];
    return Math.max(chunk.pageStart ?? 1, prev?.pageEnd ?? prev?.pageStart ?? 1);
  });
}

/** How many pages buildPages returns, worked out from page numbers alone (no chunk text needed). */
export function countPages(chunks: ChunkLayout[]): number {
  return new Set(assignPages(byIndex(chunks))).size;
}

export function buildPages(chunks: StoredChunk[]): DocumentPage[] {
  const ordered = byIndex(chunks);
  const placement = assignPages(ordered);
  const pages = new Map<number, string>();
  let prev: StoredChunk | null = null;

  for (const [i, chunk] of ordered.entries()) {
    let piece = chunk.text;
    let joiner = "\n\n";
    if (prev) {
      const stripped = stripOverlap(prev.text, chunk.text);
      piece = stripped.text;
      // After an overlap the remainder already starts with the original separator.
      if (stripped.overlapped) joiner = "";
    }

    const page = placement[i] as number;
    const existing = pages.get(page);
    if (existing === undefined) pages.set(page, piece.trimStart());
    else pages.set(page, existing + joiner + piece);
    prev = chunk;
  }

  return [...pages.entries()]
    .sort(([a], [b]) => a - b)
    .map(([page, text]) => ({ page, text: text.trim() }))
    .filter((p) => p.text.length > 0);
}
