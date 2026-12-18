import { describe, expect, it } from "vitest";
import { chunkBlocks } from "@docmind/ai-rag";
import type { Block } from "@docmind/shared";
import { inlineDisposition } from "../src/modules/documents/documents.service.js";
import { buildPages, countPages, stripOverlap } from "../src/modules/documents/pages.js";

const words = (text: string) => text.split(/\s+/).filter(Boolean);

function paragraph(page: number, n: number): Block {
  const text = Array.from(
    { length: n },
    (_, i) => `Page ${page} sentence ${i + 1} explains another detail of the subject.`,
  ).join(" ");
  return { type: "paragraph", text, page };
}

describe("stripOverlap", () => {
  it("removes the repeated tail of the previous chunk", () => {
    const prev = "First sentence here. Second sentence is the overlap.";
    const next = "Second sentence is the overlap. Third sentence is new.";
    expect(stripOverlap(prev, next)).toEqual({
      text: " Third sentence is new.",
      overlapped: true,
    });
  });

  it("leaves a chunk alone when nothing repeats", () => {
    const next = "Introduction\n\nA brand new section starts here.";
    expect(stripOverlap("The end of the previous section.", next)).toEqual({
      text: next,
      overlapped: false,
    });
  });

  it("does not treat a short coincidental match as overlap", () => {
    expect(stripOverlap("It ended. The", "The new part begins").overlapped).toBe(false);
  });

  it("only matches on word boundaries", () => {
    const prev = "Something about the restructuring of teams";
    const next = "structuring of teams continues, unrelated";
    expect(stripOverlap(prev, next).overlapped).toBe(false);
  });

  it("drops the repeated table header of a chunk that starts inside a table", () => {
    const prev = "Region | Sales\nNorth | 10\nSouth | 20\nEast | 30 units";
    const next = "Region | Sales\nEast | 30 units\nWest | 40 units";
    expect(stripOverlap(prev, next)).toEqual({ text: "\nWest | 40 units", overlapped: true });
  });
});

describe("buildPages", () => {
  it("rebuilds every page from real chunker output without losing or repeating text", () => {
    const blocks: Block[] = [
      { type: "heading", text: "Overview", level: 1, page: 1 },
      paragraph(1, 30),
      paragraph(2, 30),
      { type: "heading", text: "Details", level: 1, page: 3 },
      paragraph(3, 30),
    ];
    const chunks = chunkBlocks(blocks, { targetTokens: 120, overlapTokens: 40, minTokens: 30 });
    expect(chunks.length).toBeGreaterThan(5);

    const pages = buildPages(chunks);
    expect(pages.map((p) => p.page)).toEqual([1, 2, 3]);
    const rebuilt = pages.flatMap((p) => words(p.text));
    expect(rebuilt).toEqual(blocks.flatMap((b) => words(b.text)));
  });

  it("puts a chunk spanning pages on the first page its new text can be on", () => {
    const pages = buildPages([
      { chunkIndex: 0, text: "Alpha text on page one and page two.", pageStart: 1, pageEnd: 2 },
      { chunkIndex: 1, text: "Beta text that must be on page two.", pageStart: 1, pageEnd: 2 },
      { chunkIndex: 2, text: "Gamma text on page three.", pageStart: 3, pageEnd: 3 },
    ]);
    expect(pages).toEqual([
      { page: 1, text: "Alpha text on page one and page two." },
      { page: 2, text: "Beta text that must be on page two." },
      { page: 3, text: "Gamma text on page three." },
    ]);
  });

  it("returns formats without pages as page 1, in chunk order", () => {
    const pages = buildPages([
      { chunkIndex: 1, text: "Second part.", pageStart: null, pageEnd: null },
      { chunkIndex: 0, text: "First part.", pageStart: null, pageEnd: null },
    ]);
    expect(pages).toEqual([{ page: 1, text: "First part.\n\nSecond part." }]);
  });

  it("returns no pages for no chunks", () => {
    expect(buildPages([])).toEqual([]);
  });

  it("counts the same number of pages without needing the text", () => {
    const chunks = [
      { chunkIndex: 0, text: "Alpha text on page one and page two.", pageStart: 1, pageEnd: 2 },
      { chunkIndex: 1, text: "Beta text that must be on page two.", pageStart: 1, pageEnd: 2 },
      { chunkIndex: 2, text: "Gamma text on page five.", pageStart: 5, pageEnd: 5 },
    ];
    expect(countPages(chunks)).toBe(buildPages(chunks).length);
    expect(countPages([])).toBe(0);
  });
});

describe("inlineDisposition", () => {
  it("keeps plain names readable", () => {
    expect(inlineDisposition("Annual Report.pdf")).toBe(
      `inline; filename="Annual Report.pdf"; filename*=UTF-8''Annual%20Report.pdf`,
    );
  });

  it("cannot be broken out of by quotes, backslashes or newlines", () => {
    const header = inlineDisposition('a"b\\c\r\nX-Evil: 1.pdf');
    expect(header).not.toMatch(/[\r\n]/);
    expect(header).toContain(`filename="a_b_c__X-Evil: 1.pdf"`);
  });

  it("encodes non-ASCII names in the UTF-8 form", () => {
    const header = inlineDisposition("Résumé (final).pdf");
    expect(header).toContain(`filename="R_sum_ (final).pdf"`);
    expect(header).toContain("filename*=UTF-8''R%C3%A9sum%C3%A9%20%28final%29.pdf");
  });
});
