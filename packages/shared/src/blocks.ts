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

export interface ChunkDraft {
  chunkIndex: number;
  text: string;
  sectionTitle: string | null;
  pageStart: number | null;
  pageEnd: number | null;
  tokenCount: number;
  contentHash: string;
}
