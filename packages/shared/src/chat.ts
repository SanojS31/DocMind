/** Shown instead of an answer that the document does not support. */
export const NO_ANSWER_TEXT = "I couldn't find a reliable answer to that in this document.";

/** A quote the server has found word for word in the passage it is attributed to. */
export interface Citation {
  /** The [n] marker in the answer, starting at 1. */
  index: number;
  chunkId: string;
  documentId: string;
  /** The page the quote starts on, or null for formats without pages (DOCX, TXT). */
  page: number | null;
  sectionTitle?: string;
  quote: string;
}

/** All quotes from one page, or from one passage when the format has no pages. */
export interface CitationGroup {
  documentId: string;
  page: number | null;
  sectionTitle?: string;
  /** Every [n] marker that points at this group, in order of first appearance. */
  indexes: number[];
  quotes: string[];
}

/**
 * Events streamed by `POST /api/v1/chat`. Each one is sent as
 * `event: <type>\ndata: <the event as JSON>\n\n`.
 *
 * - `chunk`: append `text` to the answer. Verified citations appear in it as `[n]`.
 * - `citation`: a verified quote, sent just before the chunk with its `[n]`. The nth `citation`
 *   with a given index belongs to the nth `[index]` in the answer. The index is the passage's number
 *   in the prompt, so quotes from one passage share it; the web app shows a number per quote.
 * - `replace`: discard the answer and its citations so far and show `text` instead. Sent at the end
 *   when none of the quotes in an already streamed answer could be verified.
 * - `error`: the answer failed; `message` is safe to show.
 * - `done`: always last. `citations` holds the verified quotes grouped by page, ordered by first
 *   appearance, and is empty when there is no reliable answer.
 */
export type ChatEvent =
  | { type: "chunk"; text: string }
  | ({ type: "citation" } & Citation)
  | { type: "replace"; text: string }
  | { type: "error"; message: string }
  | { type: "done"; citations: CitationGroup[] };
