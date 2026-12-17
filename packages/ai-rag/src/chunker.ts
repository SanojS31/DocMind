import { createHash } from "node:crypto";
import type { Block, ChunkDraft } from "@docmind/shared";

export interface ChunkOptions {
  /** Aim for chunks of about this many tokens. */
  targetTokens: number;
  /** Repeat roughly this many tokens from the end of one chunk at the start of the next. */
  overlapTokens: number;
  /** A heading only starts a new chunk once the current one has at least this many tokens. */
  minTokens: number;
}

export const DEFAULT_CHUNK_OPTIONS: ChunkOptions = {
  targetTokens: 800,
  overlapTokens: 120,
  minTokens: 250,
};

/** Rough estimate: about four characters per token. Good enough for sizing; not used for billing. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

interface Unit {
  text: string;
  tokens: number;
  page: number | null;
  /** Heading path at this point, for example "Payment terms > Late fees". */
  section: string | null;
  heading: boolean;
  /** What to put before this unit when joining: a blank line, a newline, or a space. */
  sep: string;
  table?: { header: string | undefined; isHeaderRow: boolean };
}

const SENTENCE_END = /(?<=[.!?…。！？])\s+(?=[\p{Lu}\p{N}"'“‘(\[])|(?<=[。！？])/u;

/** Splits text that is too big for one chunk, preferring sentence boundaries, then words, then characters. */
function splitOversized(text: string, maxTokens: number): string[] {
  const maxChars = maxTokens * 4;
  const pieces: string[] = [];
  let current = "";
  const pushWord = (word: string) => {
    if (word.length > maxChars) {
      if (current) pieces.push(current);
      current = "";
      for (let i = 0; i < word.length; i += maxChars) pieces.push(word.slice(i, i + maxChars));
      return;
    }
    if (current && current.length + 1 + word.length > maxChars) {
      pieces.push(current);
      current = word;
    } else {
      current = current ? `${current} ${word}` : word;
    }
  };
  for (const word of text.split(/\s+/)) if (word) pushWord(word);
  if (current) pieces.push(current);
  return pieces;
}

function sentencesOf(text: string, maxTokens: number): string[] {
  const out: string[] = [];
  for (const sentence of text.split(SENTENCE_END)) {
    const trimmed = sentence.trim();
    if (!trimmed) continue;
    if (estimateTokens(trimmed) > maxTokens) out.push(...splitOversized(trimmed, maxTokens));
    else out.push(trimmed);
  }
  return out;
}

function sectionLabel(stack: { level: number; text: string }[]): string | null {
  if (stack.length === 0) return null;
  return stack
    .map((s) => s.text)
    .join(" > ")
    .slice(0, 200);
}

function toUnits(blocks: Block[], maxTokens: number): Unit[] {
  const units: Unit[] = [];
  const stack: { level: number; text: string }[] = [];

  for (const block of blocks) {
    if (block.type === "heading") {
      const level = block.level ?? 1;
      while (stack.length && (stack[stack.length - 1] as { level: number }).level >= level)
        stack.pop();
      stack.push({ level, text: block.text });
      units.push({
        text: block.text,
        tokens: estimateTokens(block.text),
        page: block.page,
        section: sectionLabel(stack),
        heading: true,
        sep: "\n\n",
      });
      continue;
    }

    const section = sectionLabel(stack);
    // Lists and tables keep one unit per line, so they are never cut in the middle of a row.
    const parts =
      block.type === "paragraph"
        ? sentencesOf(block.text, maxTokens)
        : block.text.split("\n").filter(Boolean);
    const ownHeader =
      block.type === "table" && block.header && block.text.startsWith(`${block.header}\n`);
    parts.forEach((part, i) => {
      const pieces = estimateTokens(part) > maxTokens ? splitOversized(part, maxTokens) : [part];
      pieces.forEach((piece, j) => {
        const first = i === 0 && j === 0;
        units.push({
          text: piece,
          tokens: estimateTokens(piece),
          page: block.page,
          section,
          heading: false,
          sep: first ? "\n\n" : block.type === "paragraph" ? " " : "\n",
          ...(block.type === "table"
            ? { table: { header: block.header, isHeaderRow: Boolean(ownHeader) && i === 0 } }
            : {}),
        });
      });
    });
  }
  return units;
}

function render(units: Unit[]): string {
  return units.map((u, i) => (i === 0 ? u.text : u.sep + u.text)).join("");
}

function overlapTail(units: Unit[], overlapTokens: number): Unit[] {
  const tail: Unit[] = [];
  let tokens = 0;
  for (let i = units.length - 1; i >= 0; i--) {
    const unit = units[i] as Unit;
    if (unit.heading) break;
    if (tokens + unit.tokens > overlapTokens) break;
    tail.unshift(unit);
    tokens += unit.tokens;
  }
  return tail;
}

/**
 * Splits a parsed document into chunks that follow its structure:
 * - paragraphs, list items and table rows are never cut mid-way unless they alone exceed the target;
 * - a new heading starts a fresh chunk (with no overlap) once the current chunk is big enough;
 * - inside a section, consecutive chunks share a small overlap so context is not lost at the seam.
 */
export function chunkBlocks(
  blocks: Block[],
  options: ChunkOptions = DEFAULT_CHUNK_OPTIONS,
): ChunkDraft[] {
  const { targetTokens, overlapTokens, minTokens } = options;
  const units = toUnits(blocks, targetTokens);
  const chunks: ChunkDraft[] = [];

  let current: Unit[] = [];
  let currentTokens = 0;
  let newUnits = 0; // units added since the last chunk was emitted (overlap does not count)

  const emit = (): void => {
    if (current.every((u) => u.heading)) return;
    let text = render(current).trim();
    // A chunk that starts in the middle of a table gets the column names, so every number keeps its meaning.
    const first = current[0];
    if (first?.table?.header && !first.table.isHeaderRow) text = `${first.table.header}\n${text}`;
    const pages = current.map((u) => u.page).filter((p): p is number => p !== null);
    chunks.push({
      chunkIndex: chunks.length,
      text,
      sectionTitle: current[0]?.section ?? null,
      pageStart: pages.length ? Math.min(...pages) : null,
      pageEnd: pages.length ? Math.max(...pages) : null,
      tokenCount: estimateTokens(text),
      contentHash: createHash("sha256").update(text).digest("hex"),
    });
  };

  const startNext = (withOverlap: boolean): void => {
    current = withOverlap ? overlapTail(current, overlapTokens) : [];
    currentTokens = current.reduce((sum, u) => sum + u.tokens, 0);
    newUnits = 0;
  };

  for (const unit of units) {
    if (unit.heading && newUnits > 0 && currentTokens >= minTokens) {
      emit();
      startNext(false);
    } else if (newUnits > 0 && currentTokens + unit.tokens > targetTokens) {
      emit();
      startNext(true);
    }
    current.push(unit);
    currentTokens += unit.tokens;
    newUnits++;
  }
  if (newUnits > 0) emit();
  return chunks;
}
