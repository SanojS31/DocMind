export const SOURCE_TEXT_MAX_CHARS = 600;

/** A passage the answer was based on, sent to the client in the `sources` chat event. */
export interface SourceReference {
  /** The [n] marker the model uses for this passage, starting at 1. */
  index: number;
  chunkId: string;
  chunkIndex: number;
  /** First page of the passage, or null for formats without pages (DOCX, TXT). */
  page: number | null;
  pageStart: number;
  pageEnd: number;
  sectionTitle?: string;
  score: number;
  /** The passage itself, cut to SOURCE_TEXT_MAX_CHARS. */
  text: string;
}

export function capSourceText(text: string, max = SOURCE_TEXT_MAX_CHARS): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}
