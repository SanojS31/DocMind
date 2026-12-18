import { getDocumentProxy } from "unpdf";
import type { Block, ParsedDocument } from "@docmind/shared";
import { ParseError } from "./errors.js";
import { LIST_ITEM } from "./headings.js";
import type { ParseLimits } from "./limits.js";
import { dehyphenate, normalizeText } from "./normalize.js";
import {
  buildTable,
  findTableRegions,
  type Band,
  type RawLine,
  type Segment,
} from "./pdf-tables.js";

interface PdfTextItem {
  str: string;
  transform: number[];
  hasEOL: boolean;
  height: number;
  width: number;
}

function isTextItem(item: unknown): item is PdfTextItem {
  return typeof item === "object" && item !== null && typeof (item as PdfTextItem).str === "string";
}

export function classifyPdfError(err: unknown): ParseError {
  const name = (err as { name?: string } | null)?.name;
  return name === "PasswordException"
    ? new ParseError("ENCRYPTED_PDF")
    : new ParseError("CORRUPT_FILE");
}

const isSideways = ({ transform: [a = 0, b = 0] }: PdfTextItem) => Math.abs(b) > Math.abs(a);

/**
 * Drops text that runs up or down the page margin, such as the arXiv stamp: it is larger than the
 * body text, so it would pass for a heading. Sideways text between the upright text (a table header,
 * an axis label) stays, and so does everything on a page that is mostly sideways.
 */
function withoutMarginStamps(items: unknown[]): unknown[] {
  const texts = items.filter(isTextItem).filter((item) => item.str.trim());
  const upright = texts.filter((item) => !isSideways(item));
  const length = (list: PdfTextItem[]) => list.reduce((sum, item) => sum + item.str.length, 0);
  if (length(upright) * 2 <= length(texts)) return items;

  const left = Math.min(...upright.map((item) => item.transform[4] ?? 0));
  const right = Math.max(...upright.map((item) => (item.transform[4] ?? 0) + (item.width || 0)));
  return items.filter((item) => {
    if (!isTextItem(item) || !isSideways(item)) return true;
    const x = item.transform[4] ?? 0;
    return x > left && x < right;
  });
}

/** Groups pdf.js text items into visual lines, remembering each line's font size, position and column gaps. */
function linesFromItems(items: unknown[]): RawLine[] {
  const lines: RawLine[] = [];
  const state: { cur: { size: number; y: number; segments: Segment[] } | null } = { cur: null };
  const push = () => {
    const cur = state.cur;
    state.cur = null;
    if (!cur) return;
    const segments = cur.segments
      .map((seg) => ({ ...seg, text: seg.text.replace(/\s+/g, " ").trim() }))
      .filter((seg) => seg.text);
    if (segments.length === 0) return;
    lines.push({
      text: segments.map((seg) => seg.text).join(" "),
      size: cur.size,
      y: cur.y,
      segments,
    });
  };

  for (const item of items) {
    if (!isTextItem(item)) continue;
    const size = Math.hypot(item.transform[0] ?? 0, item.transform[1] ?? 0) || item.height || 0;
    const y = item.transform[5] ?? 0;
    if (state.cur && Math.abs(y - state.cur.y) > Math.max(2, size * 0.4)) push();
    state.cur ??= { size: 0, y, segments: [] };

    const x0 = item.transform[4] ?? 0;
    const x1 = x0 + (item.width || 0);
    const last = state.cur.segments[state.cur.segments.length - 1];
    const blank = item.str.trim() === "";
    // A wide horizontal gap starts a new segment: that is how table columns are told apart.
    if (last && x0 - last.x1 <= Math.max(size * 0.9, 7)) {
      last.text += item.str;
      if (!blank) last.x1 = Math.max(last.x1, x1);
    } else if (!blank) {
      state.cur.segments.push({ text: item.str, x0, x1 });
    }
    if (item.str.trim()) state.cur.size = Math.max(state.cur.size, size);
    if (item.hasEOL) push();
  }
  push();
  return lines;
}

const PAGE_NUMBER_LINE = /^(?:page\s*)?\d{1,4}(?:\s*(?:of|\/)\s*\d{1,4})?$/i;

function edgeKey(text: string): string {
  return text.toLowerCase().replace(/\d+/g, "#").replace(/\s+/g, " ").trim();
}

/**
 * A line with multiple segments whose x0 positions align with the interior lines of its page
 * is a table row, not a running header/footer.
 */
function isTableLike(line: RawLine, allLines: RawLine[]): boolean {
  if (line.segments.length >= 3) return true;
  if (line.segments.length < 2) return false;
  // Two segments: check whether the x0 positions match a neighbouring interior line.
  const interior = allLines.filter((l) => l !== line && l.segments.length >= 2);
  if (interior.length === 0) return false;
  return line.segments.every((seg) =>
    interior.some((other) => other.segments.some((s) => Math.abs(s.x0 - seg.x0) <= 3)),
  );
}

/**
 * Removes running headers, footers and page numbers: lines that repeat at the top or bottom of most
 * pages, or of nearly every left or right page.
 */
export function stripRepeatedLines(pages: RawLine[][]): RawLine[][] {
  const isEdge = (index: number, length: number) => index < 2 || index >= length - 2;
  const counts = new Map<string, [left: number, right: number]>();
  pages.forEach((lines, page) => {
    const keys = new Set<string>();
    lines.forEach((line, i) => {
      if (isEdge(i, lines.length)) keys.add(edgeKey(line.text));
    });
    for (const key of keys) {
      const count = counts.get(key) ?? [0, 0];
      count[page % 2 ? 1 : 0]++;
      counts.set(key, count);
    }
  });
  const atLeast = (count: number, share: number, of: number) =>
    count >= Math.max(3, Math.ceil(of * share));
  const isRunning = (text: string) => {
    const [left, right] = counts.get(edgeKey(text)) ?? [0, 0];
    return (
      atLeast(left + right, 0.6, pages.length) ||
      atLeast(left, 0.8, Math.ceil(pages.length / 2)) ||
      atLeast(right, 0.8, Math.floor(pages.length / 2))
    );
  };

  return pages.map((lines) =>
    lines.filter((line, i) => {
      if (!isEdge(i, lines.length)) return true;
      if (PAGE_NUMBER_LINE.test(line.text.trim())) return false;
      if (isTableLike(line, lines)) return true;
      return !isRunning(line.text);
    }),
  );
}

const roundSize = (size: number) => Math.round(size * 2) / 2;

function bodyFontSize(lines: RawLine[]): number {
  const weight = new Map<number, number>();
  for (const line of lines) {
    const key = roundSize(line.size);
    weight.set(key, (weight.get(key) ?? 0) + line.text.length);
  }
  let best = 0;
  let bestWeight = -1;
  for (const [size, w] of weight) {
    if (w > bestWeight) {
      best = size;
      bestWeight = w;
    }
  }
  return best;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] as number;
}

interface Context {
  body: number;
  headingSizes: number[];
  breakGap: number;
}

function joinWrapped(lines: string[]): string {
  return lines.reduce((acc, line) => {
    if (!acc) return line;
    return /\p{L}-$/u.test(acc) && /^\p{Ll}/u.test(line)
      ? acc.slice(0, -1) + line
      : `${acc} ${line}`;
  }, "");
}

interface TableTail {
  bands: Band[];
  header: string | undefined;
}

function buildPageBlocks(
  lines: RawLine[],
  page: number,
  ctx: Context,
  previous: TableTail | null,
): { blocks: Block[]; tail: TableTail | null } {
  const blocks: Block[] = [];
  const state: { cur: { type: "paragraph" | "list"; items: string[] } | null } = { cur: null };
  let prev: RawLine | null = null;

  const flush = () => {
    const cur = state.cur;
    state.cur = null;
    if (!cur) return;
    const text = normalizeText(
      cur.type === "list" ? cur.items.join("\n") : dehyphenate(joinWrapped(cur.items)),
    );
    if (text) blocks.push({ type: cur.type, text, page });
  };

  const regions = findTableRegions(lines, previous?.bands ?? null);
  let tail: TableTail | null = null;
  let index = 0;
  while (index < lines.length) {
    const region = regions.find((r) => r.start === index);
    if (region) {
      const table = buildTable(
        lines.slice(region.start, region.end),
        region.start === 0 && previous ? previous : null,
      );
      if (table) {
        flush();
        blocks.push({
          type: "table",
          text: table.text,
          page,
          ...(table.header ? { header: table.header } : {}),
        });
        prev = lines[region.end - 1] as RawLine;
        index = region.end;
        tail = { bands: table.bands, header: table.header ?? previous?.header };
        continue;
      }
    }

    const line = lines[index] as RawLine;
    index++;
    tail = null;
    const gap = prev ? prev.y - line.y : 0;
    const isHeading = line.size >= ctx.body * 1.15 && line.text.length <= 160;

    if (isHeading) {
      flush();
      const level = Math.min(
        3,
        ctx.headingSizes.findIndex((s) => Math.abs(s - roundSize(line.size)) < 0.6) + 1 || 1,
      );
      const last = blocks[blocks.length - 1];
      if (
        last &&
        last.type === "heading" &&
        last.level === level &&
        last.page === page &&
        gap < ctx.breakGap
      ) {
        last.text = `${last.text} ${line.text}`; // a title that wraps over two lines
      } else {
        blocks.push({ type: "heading", level, text: normalizeText(line.text), page });
      }
    } else {
      const startsList = LIST_ITEM.test(line.text);
      const cur = state.cur;
      const continues =
        cur !== null && gap <= ctx.breakGap && !(startsList && cur.type === "paragraph");
      if (cur && continues && startsList) {
        cur.items.push(line.text);
      } else if (cur && continues && !startsList) {
        if (cur.type === "list") cur.items[cur.items.length - 1] += ` ${line.text}`;
        else cur.items.push(line.text);
      } else {
        flush();
        state.cur = { type: startsList ? "list" : "paragraph", items: [line.text] };
      }
    }
    prev = line;
  }
  flush();
  return { blocks, tail };
}

/**
 * A table that continues on the next page usually has no header there, or repeats the old one.
 * Either way the continuation inherits the header, and a repeated header row is dropped.
 */
export function linkTableHeaders(blocks: Block[]): void {
  for (let i = 1; i < blocks.length; i++) {
    const block = blocks[i] as Block;
    const prev = blocks[i - 1] as Block;
    if (block.type !== "table" || prev.type !== "table" || !prev.header) continue;
    if ((block.page ?? 0) - (prev.page ?? 0) > 1) continue;
    const columns = (text: string) => text.split(" | ").length;

    if (!block.header) {
      if (columns(block.text.split("\n")[0] ?? "") === columns(prev.header))
        block.header = prev.header;
    } else if (block.header.toLowerCase() === prev.header.toLowerCase()) {
      block.text = block.text.split("\n").slice(1).join("\n");
      block.header = prev.header;
    }
  }
}

export async function parsePdf(data: Buffer, limits: ParseLimits): Promise<ParsedDocument> {
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  try {
    pdf = await getDocumentProxy(new Uint8Array(data));
  } catch (err) {
    throw classifyPdfError(err);
  }

  try {
    const pageCount = pdf.numPages;
    if (pageCount < 1) throw new ParseError("CORRUPT_FILE");
    if (pageCount > limits.maxPdfPages) throw new ParseError("TOO_MANY_PAGES");

    const rawPages: RawLine[][] = [];
    let totalChars = 0;
    for (let n = 1; n <= pageCount; n++) {
      const page = await pdf.getPage(n);
      const content = await page.getTextContent();
      const lines = linesFromItems(withoutMarginStamps(content.items));
      page.cleanup();
      totalChars += lines.reduce((sum, l) => sum + l.text.length, 0);
      if (totalChars > limits.maxTextChars) throw new ParseError("TEXT_TOO_LONG");
      rawPages.push(lines);
    }

    // Pages with almost no text are most likely scans (pictures of text).
    const pagesWithText = rawPages.filter(
      (lines) => lines.reduce((sum, l) => sum + l.text.replace(/\s/g, "").length, 0) >= 30,
    ).length;
    if (pagesWithText / pageCount < 0.5) throw new ParseError("SCANNED_PDF_UNSUPPORTED");

    const pages = stripRepeatedLines(rawPages);
    const all = pages.flat();
    const body = bodyFontSize(all);
    const headingSizes = [
      ...new Set(all.filter((l) => l.size >= body * 1.15).map((l) => roundSize(l.size))),
    ].sort((a, b) => b - a);
    const gaps: number[] = [];
    for (const lines of pages) {
      for (let i = 1; i < lines.length; i++) {
        const gap = (lines[i - 1] as RawLine).y - (lines[i] as RawLine).y;
        if (gap > 0) gaps.push(gap);
      }
    }
    const ctx: Context = { body, headingSizes, breakGap: (median(gaps) || body * 1.3) * 1.5 };

    const blocks: Block[] = [];
    let tail: TableTail | null = null;
    pages.forEach((lines, i) => {
      const built = buildPageBlocks(lines, i + 1, ctx, tail);
      blocks.push(...built.blocks.filter((b) => b.text.length > 0));
      tail = built.tail;
    });
    linkTableHeaders(blocks);
    const characterCount = blocks.reduce((sum, b) => sum + b.text.length, 0);
    if (characterCount === 0) throw new ParseError("EMPTY_DOCUMENT");
    return { blocks, pageCount, characterCount };
  } catch (err) {
    throw err instanceof ParseError ? err : classifyPdfError(err);
  } finally {
    // Releases the parser's resources, including its internal worker.
    await pdf.loadingTask.destroy();
  }
}
