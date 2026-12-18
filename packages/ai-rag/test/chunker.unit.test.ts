import { describe, expect, it } from "vitest";
import type { Block } from "@docmind/shared";
import { chunkBlocks, estimateTokens } from "../src/chunker.js";

const options = { targetTokens: 100, overlapTokens: 20, minTokens: 40 };

const para = (text: string, page: number | null = null): Block => ({
  type: "paragraph",
  text,
  page,
});
const heading = (text: string, level = 1, page: number | null = null): Block => ({
  type: "heading",
  text,
  level,
  page,
});

/** `n` sentences, each about 12 tokens, all different so overlap can be verified. */
const sentences = (n: number, tag = "s") =>
  Array.from(
    { length: n },
    (_, i) => `Sentence ${tag}${i + 1} talks about topic ${tag}${i + 1} in detail.`,
  ).join(" ");

describe("chunkBlocks", () => {
  it("keeps a small document in one chunk", () => {
    const chunks = chunkBlocks([heading("Intro"), para("A short paragraph.")], options);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toMatchObject({ chunkIndex: 0, sectionTitle: "Intro" });
    expect(chunks[0]?.text).toBe("Intro\n\nA short paragraph.");
  });

  it("returns nothing for an empty document or one with only headings", () => {
    expect(chunkBlocks([], options)).toEqual([]);
    expect(chunkBlocks([heading("Lonely heading")], options)).toEqual([]);
  });

  it("splits long text near the target size and never exceeds it by much", () => {
    const chunks = chunkBlocks([para(sentences(40))], options);
    expect(chunks.length).toBeGreaterThan(3);
    for (const chunk of chunks)
      expect(chunk.tokenCount).toBeLessThanOrEqual(options.targetTokens + 5);
    expect(chunks.map((c) => c.chunkIndex)).toEqual(chunks.map((_, i) => i));
  });

  it("repeats a small tail of the previous chunk at the start of the next", () => {
    const chunks = chunkBlocks([para(sentences(40))], options);
    const first = chunks[0]?.text ?? "";
    const second = chunks[1]?.text ?? "";
    const lastSentenceOfFirst = first.split(". ").pop() ?? "";
    expect(second.startsWith(lastSentenceOfFirst.slice(0, 20))).toBe(true);
    expect(estimateTokens(second)).toBeGreaterThan(options.overlapTokens);
  });

  it("starts a new chunk at a heading once the current one is big enough, without overlap", () => {
    const chunks = chunkBlocks(
      [heading("Refunds"), para(sentences(8, "a")), heading("Shipping"), para(sentences(8, "b"))],
      options,
    );
    expect(chunks).toHaveLength(2);
    expect(chunks[0]?.sectionTitle).toBe("Refunds");
    expect(chunks[1]?.sectionTitle).toBe("Shipping");
    expect(chunks[1]?.text.startsWith("Shipping")).toBe(true);
    expect(chunks[1]?.text).not.toContain("Sentence a");
  });

  it("keeps tiny sections together instead of making tiny chunks", () => {
    const chunks = chunkBlocks(
      [heading("A"), para("One short line."), heading("B"), para("Another short line.")],
      options,
    );
    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.text).toContain("B");
  });

  it("builds a heading path for nested sections", () => {
    const chunks = chunkBlocks(
      [
        heading("Payment", 1),
        para(sentences(10, "p")),
        heading("Late fees", 2),
        para(sentences(10, "q")),
        heading("Cancellation", 1),
        para(sentences(10, "r")),
      ],
      options,
    );
    const titles = chunks.map((c) => c.sectionTitle);
    expect(titles).toContain("Payment > Late fees");
    expect(titles).toContain("Cancellation");
    expect(titles.some((t) => t === "Cancellation > Late fees")).toBe(false);
  });

  it("tracks the page range of each chunk", () => {
    const chunks = chunkBlocks(
      [para(sentences(12, "x"), 1), para(sentences(12, "y"), 2), para(sentences(12, "z"), 3)],
      options,
    );
    expect(chunks[0]?.pageStart).toBe(1);
    expect(chunks.at(-1)?.pageEnd).toBe(3);
    for (const chunk of chunks)
      expect(chunk.pageEnd ?? 0).toBeGreaterThanOrEqual(chunk.pageStart ?? 0);
  });

  it("records which part of the text is on which page, overlap included", () => {
    const tags = ["x", "y", "z"];
    const chunks = chunkBlocks(
      tags.map((tag, i) => para(sentences(12, tag), i + 1)),
      options,
    );
    expect(chunks.some((c) => c.pageSpans.length > 1)).toBe(true);
    for (const { text, pageStart, pageEnd, pageSpans } of chunks) {
      expect(pageSpans[0]).toMatchObject({ page: pageStart, start: 0 });
      expect(pageSpans.at(-1)).toMatchObject({ page: pageEnd, end: text.length });
      for (const { page, start, end } of pageSpans) {
        const tag = tags[page - 1];
        const part = text.slice(start, end);
        expect(part).toMatch(/^Sentence .* in detail\.$/);
        expect(part.match(/Sentence \w/g)?.every((s) => s === `Sentence ${tag}`)).toBe(true);
      }
    }
  });

  it("leaves pages empty for formats without pages", () => {
    const chunks = chunkBlocks([para("No pages here.")], options);
    expect(chunks[0]).toMatchObject({ pageStart: null, pageEnd: null, pageSpans: [] });
  });

  it("never cuts a table row or list item in the middle", () => {
    const rows = Array.from({ length: 30 }, (_, i) => `Item ${i} | price ${i} | stock ${i}`).join(
      "\n",
    );
    const chunks = chunkBlocks([{ type: "table", text: rows, page: null }], options);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      for (const line of chunk.text.split("\n"))
        expect(line).toMatch(/^Item \d+ \| price \d+ \| stock \d+$/);
    }
  });

  it("splits a single giant sentence and even a giant unbroken word", () => {
    const giantSentence = "word ".repeat(600).trim();
    const unbroken = "x".repeat(5000);
    for (const text of [giantSentence, unbroken]) {
      const chunks = chunkBlocks([para(text)], options);
      expect(chunks.length).toBeGreaterThan(1);
      for (const chunk of chunks)
        expect(chunk.tokenCount).toBeLessThanOrEqual(options.targetTokens + 5);
    }
  });

  it("is deterministic and gives each distinct chunk its own content hash", () => {
    const blocks = [heading("H"), para(sentences(30))];
    const a = chunkBlocks(blocks, options);
    const b = chunkBlocks(blocks, options);
    expect(a).toEqual(b);
    expect(new Set(a.map((c) => c.contentHash)).size).toBe(a.length);
    expect(a[0]?.contentHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("does not lose any sentence", () => {
    const text = sentences(60);
    const joined = chunkBlocks([para(text)], options)
      .map((c) => c.text)
      .join(" ");
    for (let i = 1; i <= 60; i++) expect(joined).toContain(`Sentence s${i} talks`);
  });

  it("handles Chinese and Tamil text", () => {
    const chinese = "这是第一句话。这是第二句话。".repeat(60);
    const tamil = "இது ஒரு சோதனை வாக்கியம். ".repeat(80);
    expect(chunkBlocks([para(chinese)], options).length).toBeGreaterThan(1);
    expect(chunkBlocks([para(tamil)], options).length).toBeGreaterThan(1);
  });

  it("works with the default options", () => {
    const chunks = chunkBlocks([heading("Doc"), para(sentences(400))]);
    expect(chunks.length).toBeGreaterThan(2);
    for (const chunk of chunks) expect(chunk.tokenCount).toBeLessThanOrEqual(810);
  });

  it("handles a single word", () => {
    const chunks = chunkBlocks([para("hello")], options);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.text).toBe("hello");
  });

  it("handles text exactly at the target token boundary", () => {
    const exactText = "w".repeat(options.targetTokens * 4);
    const chunks = chunkBlocks([para(exactText)], options);
    expect(chunks.length).toBeGreaterThanOrEqual(1);
    for (const chunk of chunks)
      expect(chunk.tokenCount).toBeLessThanOrEqual(options.targetTokens + 5);
  });

  it("handles list blocks without splitting mid-item", () => {
    const items = Array.from({ length: 20 }, (_, i) => `- Item number ${i + 1} with detail`).join(
      "\n",
    );
    const chunks = chunkBlocks([{ type: "list", text: items, page: 1 }], options);
    for (const chunk of chunks) {
      for (const line of chunk.text.split("\n")) {
        expect(line).toMatch(/^- Item number \d+ with detail$/);
      }
    }
  });
});

describe("tables", () => {
  const header = "Branch | Manager | Staff | Status";
  const row = (i: number) => `BR-${100 + i} | Manager ${100 + i} | ${10 + i} | Open`;
  const table = (rows: number, withHeader = true): Block => ({
    type: "table",
    page: 1,
    ...(withHeader ? { header } : {}),
    text: [...(withHeader ? [header] : []), ...Array.from({ length: rows }, (_, i) => row(i))].join(
      "\n",
    ),
  });

  it("repeats the column names at the top of every chunk that starts mid-table", () => {
    const chunks = chunkBlocks([table(40)], options);
    expect(chunks.length).toBeGreaterThan(2);
    for (const chunk of chunks) expect(chunk.text.split("\n")[0]).toBe(header);
    // The header is not duplicated in the first chunk, which already starts with it.
    expect(chunks[0]?.text.split("\n").filter((l) => l === header)).toHaveLength(1);
  });

  it("keeps every row exactly as written and loses none", () => {
    const text = chunkBlocks([table(40)], options)
      .map((c) => c.text)
      .join("\n");
    for (let i = 0; i < 40; i++) expect(text).toContain(row(i));
  });

  it("repeats an inherited header for a table continued from the previous page", () => {
    const chunks = chunkBlocks([table(25), { ...table(25, false), header, page: 2 }], options);
    const secondPage = chunks.filter((c) => c.pageStart === 2);
    expect(secondPage.length).toBeGreaterThan(0);
    for (const chunk of secondPage) {
      expect(chunk.text.split("\n")[0]).toBe(header);
      expect(chunk.pageSpans).toEqual([{ page: 2, start: 0, end: chunk.text.length }]);
    }
  });

  it("does not add anything to tables without a header or to normal text", () => {
    const plain = chunkBlocks([table(40, false)], options);
    for (const chunk of plain) expect(chunk.text).not.toContain("Branch | Manager");
    const prose = chunkBlocks([para(sentences(40))], options);
    for (const chunk of prose) expect(chunk.text).not.toContain(" | ");
  });
});
