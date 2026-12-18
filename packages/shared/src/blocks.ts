export type BlockType = "heading" | "paragraph" | "list" | "table";

/** One structural piece of a document, in reading order. */
export interface Block {
  type: BlockType;
  text: string;
  /** Heading depth (1 is the highest). Only set for headings. */
  level?: number;
  /** Page number for PDFs; null for formats without fixed pages. */
  page: number | null;
  header?: string;
}

export interface ParsedDocument {
  blocks: Block[];
  pageCount: number | null;
  characterCount: number;
}

/** The part of a chunk's text, characters `start` to `end` (exclusive), that is on one page. */
export interface PageSpan {
  page: number;
  start: number;
  end: number;
}

export interface ChunkDraft {
  chunkIndex: number;
  text: string;
  sectionTitle: string | null;
  pageStart: number | null;
  pageEnd: number | null;
  /** In reading order; empty for formats without pages. */
  pageSpans: PageSpan[];
  tokenCount: number;
  contentHash: string;
}
