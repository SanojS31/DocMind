import { Unzip, UnzipInflate } from "fflate";
import { XMLParser } from "fast-xml-parser";
import type { Block, ParsedDocument } from "@docmind/shared";
import { ParseError } from "./errors.js";
import type { ParseLimits } from "./limits.js";
import { normalizeText } from "./normalize.js";

/**
 * Extracts word/document.xml while counting the bytes that really come out of the decompressor.
 * The sizes written inside a ZIP file can be forged, so they are never trusted here.
 */
export function extractDocumentXml(data: Uint8Array, maxBytes: number): string {
  const chunks: Uint8Array[] = [];
  let total = 0;
  let found = false;
  let failure: ParseError | null = null;

  const unzip = new Unzip();
  unzip.register(UnzipInflate);
  unzip.onfile = (file) => {
    if (file.name !== "word/document.xml") return;
    found = true;
    file.ondata = (err, chunk) => {
      if (failure) return;
      if (err) {
        failure = new ParseError("CORRUPT_FILE");
        return;
      }
      total += chunk.length;
      if (total > maxBytes) {
        failure = new ParseError("TEXT_TOO_LONG");
        file.terminate();
        return;
      }
      chunks.push(chunk);
    };
    file.start();
  };

  try {
    unzip.push(data, true);
  } catch {
    throw new ParseError("CORRUPT_FILE");
  }
  if (failure) throw failure;
  if (!found) throw new ParseError("CORRUPT_FILE");
  return Buffer.concat(chunks).toString("utf8");
}

type XNode = Record<string, unknown>;

const parser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  trimValues: false,
  parseTagValue: false,
  parseAttributeValue: false,
});

function tagOf(node: XNode): string | null {
  for (const key of Object.keys(node)) if (key !== ":@") return key;
  return null;
}

function childrenOf(node: XNode, tag: string): XNode[] {
  const value = node[tag];
  return Array.isArray(value) ? (value as XNode[]) : [];
}

function attrOf(node: XNode, name: string): string | undefined {
  const attrs = node[":@"] as Record<string, string> | undefined;
  return attrs?.[`@_${name}`];
}

function findChild(nodes: XNode[], tag: string): XNode | undefined {
  return nodes.find((n) => tagOf(n) === tag);
}

const SKIPPED = new Set(["w:pPr", "w:rPr", "w:delText", "w:instrText"]);

/** Collects the visible text of a paragraph, in order, ignoring formatting and deleted text. */
function collectText(nodes: XNode[], insideText = false): string {
  let out = "";
  for (const node of nodes) {
    const tag = tagOf(node);
    if (!tag || SKIPPED.has(tag)) continue;
    if (tag === "#text") {
      if (insideText) out += String(node["#text"] ?? "");
    } else if (tag === "w:t") {
      out += collectText(childrenOf(node, tag), true);
    } else if (tag === "w:tab") {
      out += "\t";
    } else if (tag === "w:br" || tag === "w:cr") {
      out += "\n";
    } else {
      out += collectText(childrenOf(node, tag), insideText);
    }
  }
  return out;
}

function headingLevel(pPr: XNode[]): number | null {
  const style = attrOf(findChild(pPr, "w:pStyle") ?? {}, "w:val") ?? "";
  const match = /^heading\s*([1-9])$/i.exec(style);
  if (match) return Number(match[1]);
  if (/^title$/i.test(style)) return 1;
  if (/^subtitle$/i.test(style)) return 2;
  const outline = attrOf(findChild(pPr, "w:outlineLvl") ?? {}, "w:val");
  if (outline !== undefined && /^[0-8]$/.test(outline)) return Number(outline) + 1;
  return null;
}

function paragraphBlock(node: XNode): Block | null {
  const children = childrenOf(node, "w:p");
  const pPr = childrenOf(findChild(children, "w:pPr") ?? {}, "w:pPr");
  const text = normalizeText(collectText(children));
  if (!text) return null;

  const level = headingLevel(pPr);
  if (level !== null) return { type: "heading", level, text, page: null };
  if (findChild(pPr, "w:numPr")) return { type: "list", text, page: null };
  return { type: "paragraph", text, page: null };
}

function tableBlock(node: XNode): Block | null {
  const rows: string[] = [];
  for (const row of childrenOf(node, "w:tbl").filter((n) => tagOf(n) === "w:tr")) {
    const cells = childrenOf(row, "w:tr")
      .filter((n) => tagOf(n) === "w:tc")
      .map((cell) =>
        normalizeText(
          childrenOf(cell, "w:tc")
            .filter((n) => tagOf(n) === "w:p")
            .map((p) => collectText(childrenOf(p, "w:p")))
            .join(" "),
        ),
      )
      .filter(Boolean);
    if (cells.length) rows.push(cells.join(" | "));
  }
  if (rows.length === 0) return null;
  // Word tables almost always start with a header row.
  const header = rows.length > 1 ? (rows[0] as string).slice(0, 300) : undefined;
  return { type: "table", text: rows.join("\n"), page: null, ...(header ? { header } : {}) };
}

function walk(nodes: XNode[], blocks: Block[]): void {
  for (const node of nodes) {
    const tag = tagOf(node);
    if (tag === "w:p") {
      const block = paragraphBlock(node);
      if (block) blocks.push(block);
    } else if (tag === "w:tbl") {
      const block = tableBlock(node);
      if (block) blocks.push(block);
    } else if (tag && tag !== "#text") {
      walk(childrenOf(node, tag), blocks); // body, content controls, and similar wrappers
    }
  }
}

function mergeAdjacentLists(blocks: Block[]): Block[] {
  const merged: Block[] = [];
  for (const block of blocks) {
    const last = merged[merged.length - 1];
    if (last && last.type === "list" && block.type === "list") {
      last.text += `\n${block.text}`;
    } else {
      merged.push({ ...block });
    }
  }
  return merged;
}

export function parseDocx(data: Buffer, limits: ParseLimits): ParsedDocument {
  const xml = extractDocumentXml(new Uint8Array(data), limits.maxDocxXmlBytes);
  let tree: XNode[];
  try {
    tree = parser.parse(xml) as XNode[];
  } catch {
    throw new ParseError("CORRUPT_FILE");
  }

  const blocks: Block[] = [];
  walk(tree, blocks);
  const merged = mergeAdjacentLists(blocks);
  const characterCount = merged.reduce((sum, b) => sum + b.text.length, 0);
  if (characterCount === 0) throw new ParseError("EMPTY_DOCUMENT");
  if (characterCount > limits.maxTextChars) throw new ParseError("TEXT_TOO_LONG");
  return { blocks: merged, pageCount: null, characterCount };
}
