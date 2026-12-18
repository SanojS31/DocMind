import { NO_ANSWER_TEXT, type ChatEvent, type Citation, type CitationGroup } from "@docmind/shared";
import { NOT_FOUND } from "./prompt.js";
import type { RetrievedChunk } from "./retriever.js";

const MIN_QUOTE_CHARS = 4;
/** An open marker longer than this is missing its closing brackets. */
const MAX_MARKER_CHARS = 800;

const MARKER_OPEN = /^\[\[\s*(\d{1,3})\s*\|/;
const MARKER_OPEN_PARTIAL = /^\[(\[(\s*(\d{1,3}\s*)?)?)?$/;
const BARE_NUMBER = /^\[(\d{1,3})\]/;
const BARE_NUMBER_PARTIAL = /^\[\d{0,3}$/;

/** Reduces text to what must match for a quote to count as verbatim: the words and punctuation. */
export function normalizeQuote(text: string): string {
  return text
    .toLowerCase()
    .replace(/[|*_#`]/g, "")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐‑–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

export function isVerbatim(quote: string, source: string): boolean {
  const needle = normalizeQuote(quote);
  return needle.length >= MIN_QUOTE_CHARS && normalizeQuote(source).includes(needle);
}

export function groupCitations(citations: Citation[]): CitationGroup[] {
  const groups = new Map<string, CitationGroup>();
  for (const { documentId, chunkId, page, sectionTitle, index, quote } of citations) {
    const key = page === null ? `${documentId}:chunk:${chunkId}` : `${documentId}:page:${page}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        documentId,
        page,
        indexes: [],
        quotes: [],
        ...(sectionTitle ? { sectionTitle } : {}),
      };
      groups.set(key, group);
    }
    if (!group.indexes.includes(index)) group.indexes.push(index);
    if (!group.quotes.includes(quote)) group.quotes.push(quote);
  }
  return [...groups.values()];
}

type Token =
  | { type: "text"; text: string }
  | { type: "marker"; index: number; quote: string }
  /** A citation without a usable quote: a bare [n], or a marker cut off by the end of the stream. */
  | { type: "unquoted"; index: number; raw: string };

/** Splits streamed text into plain text and markers, keeping back only an unfinished marker. */
class MarkerParser {
  private buffer = "";

  push(text: string): Token[] {
    this.buffer += text;
    const tokens: Token[] = [];

    while (this.buffer) {
      const at = this.buffer.indexOf("[");
      if (at !== 0) {
        tokens.push({ type: "text", text: at < 0 ? this.buffer : this.buffer.slice(0, at) });
        this.buffer = at < 0 ? "" : this.buffer.slice(at);
        continue;
      }

      const open = MARKER_OPEN.exec(this.buffer);
      if (open) {
        const end = this.buffer.indexOf("]]", open[0].length);
        if (end >= 0) {
          const quote = this.buffer.slice(open[0].length, end).trim();
          tokens.push({
            type: "marker",
            index: Number(open[1]),
            quote: quote.replace(/^["“]/, "").replace(/["”]$/, "").trim(),
          });
          this.buffer = this.buffer.slice(end + 2);
          continue;
        }
        if (this.buffer.length <= MAX_MARKER_CHARS) break;
        // Never closed: give the text back rather than swallow the rest of the answer.
        this.buffer = this.buffer.slice(open[0].length);
        continue;
      }

      const bare = BARE_NUMBER.exec(this.buffer);
      if (bare) {
        tokens.push({ type: "unquoted", index: Number(bare[1]), raw: bare[0] });
        this.buffer = this.buffer.slice(bare[0].length);
        continue;
      }

      if (MARKER_OPEN_PARTIAL.test(this.buffer) || BARE_NUMBER_PARTIAL.test(this.buffer)) break;
      tokens.push({ type: "text", text: "[" });
      this.buffer = this.buffer.slice(1);
    }
    return tokens;
  }

  flush(): Token[] {
    const rest = this.buffer;
    this.buffer = "";
    if (!rest) return [];
    const open = MARKER_OPEN.exec(rest);
    if (open) return [{ type: "unquoted", index: Number(open[1]), raw: "" }];
    return [{ type: "text", text: rest }];
  }
}

export interface DroppedQuote {
  index: number;
  quote: string;
}

export interface CitationStreamOptions {
  /** The passages in the order they were numbered in the prompt. */
  chunks: RetrievedChunk[];
  documentId: string;
  onDropped?: (dropped: DroppedQuote) => void;
}

/**
 * Turns raw model output into chat events: `[[n|"quote"]]` becomes `[n]` plus a `citation` event
 * when the quote really is in source n, and disappears when it is not.
 */
export async function* streamWithCitations(
  stream: AsyncIterable<string>,
  { chunks, documentId, onDropped }: CitationStreamOptions,
): AsyncGenerator<ChatEvent, void, unknown> {
  const parser = new MarkerParser();
  const citations: Citation[] = [];
  let shown = "";
  // Trailing whitespace waits for the next text, so a dropped marker leaves no gap behind.
  let space = "";
  let justDropped = false;

  const write = (text: string): ChatEvent[] => {
    if (!text) return [];
    if (justDropped && /^[\s.,;:!?)]/.test(text)) space = "";
    justDropped = false;
    const full = space + text;
    const visible = full.trimEnd();
    space = full.slice(visible.length);
    if (!visible) return [];
    shown += visible;
    return [{ type: "chunk", text: visible }];
  };

  const drop = (index: number, quote: string) => {
    justDropped = true;
    onDropped?.({ index, quote });
  };

  const handle = (token: Token): ChatEvent[] => {
    if (token.type === "text") return write(token.text);

    if (token.type === "unquoted") {
      // "items[1]" is content, and so is a number that no source has.
      const isContent = !chunks[token.index - 1] || (!space && /\w$/.test(shown));
      if (isContent) return write(token.raw);
      drop(token.index, "");
      return [];
    }

    const chunk = chunks[token.index - 1];
    if (!chunk || !isVerbatim(token.quote, chunk.text)) {
      drop(token.index, token.quote);
      return [];
    }
    const citation: Citation = {
      index: token.index,
      chunkId: chunk.chunkId,
      documentId,
      // The retriever reports 0 for formats without pages.
      page: chunk.pageStart > 0 ? chunk.pageStart : null,
      ...(chunk.sectionTitle ? { sectionTitle: chunk.sectionTitle } : {}),
      quote: token.quote,
    };
    citations.push(citation);
    return [{ type: "citation", ...citation }, ...write(`[${token.index}]`)];
  };

  let started = false;
  let head = "";
  for await (let text of stream) {
    if (!started) {
      head = (head + text).trimStart();
      if (head.startsWith(NOT_FOUND)) break;
      if (NOT_FOUND.startsWith(head)) continue;
      started = true;
      text = head;
    }
    for (const token of parser.push(text)) yield* handle(token);
  }
  if (started) for (const token of parser.flush()) yield* handle(token);

  if (citations.length === 0) {
    yield { type: shown ? "replace" : "chunk", text: NO_ANSWER_TEXT };
  }
  yield { type: "done", citations: groupCitations(citations) };
}
