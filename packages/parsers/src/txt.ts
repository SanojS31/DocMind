import type { Block, ParsedDocument } from "@docmind/shared";
import { ParseError } from "./errors.js";
import { headingFromPlainLine, LIST_ITEM } from "./headings.js";
import type { ParseLimits } from "./limits.js";
import { normalizeText } from "./normalize.js";

/** Turns plain paragraphs (blank-line separated) into blocks. Used for TXT files. */
export function blocksFromText(text: string, page: number | null = null): Block[] {
  const blocks: Block[] = [];
  for (const paragraph of text.split(/\n{2,}/)) {
    const lines = paragraph
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;

    const heading = lines.length === 1 ? headingFromPlainLine(lines[0] as string) : null;
    if (heading) {
      blocks.push({ type: "heading", level: heading.level, text: heading.text, page });
    } else if (lines.every((l) => LIST_ITEM.test(l))) {
      blocks.push({ type: "list", text: lines.join("\n"), page });
    } else {
      // Hard-wrapped lines belong to the same paragraph.
      blocks.push({ type: "paragraph", text: lines.join(" "), page });
    }
  }
  return blocks;
}

export function parseTxt(data: Buffer, limits: ParseLimits): ParsedDocument {
  const text = normalizeText(new TextDecoder("utf-8").decode(data));
  if (!text) throw new ParseError("EMPTY_DOCUMENT");
  if (text.length > limits.maxTextChars) throw new ParseError("TEXT_TOO_LONG");
  return { blocks: blocksFromText(text), pageCount: null, characterCount: text.length };
}
