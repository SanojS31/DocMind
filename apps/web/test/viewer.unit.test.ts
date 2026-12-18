import { describe, expect, it } from "vitest";
import { findQuote } from "../src/lib/viewer/quote-match";
import { splitIntoSheets } from "../src/lib/viewer/sheets";

const matched = (texts: string[], quote: string) =>
  findQuote(texts, quote).map((s) => texts[s.index]!.slice(s.start, s.end));

describe("findQuote", () => {
  it("finds a quote inside one text and returns its exact range", () => {
    expect(findQuote(["The capital is Paris."], "capital IS")).toEqual([
      { index: 0, start: 4, end: 14 },
    ]);
  });

  it("finds a quote across spans, with or without spaces between them", () => {
    expect(matched(["The capital", "of France", " is Paris."], "capital of France is")).toEqual([
      "capital",
      "of France",
      " is".trim(),
    ]);
  });

  it("matches a word the page splits with a hyphen", () => {
    expect(matched(["for exam-", "ple this"], "example this")).toEqual(["exam", "ple this"]);
  });

  it("ignores ligatures, accents in composed form, typographic quotes and table markup", () => {
    expect(matched(["The eﬃcient café’s"], "efficient café's")).toEqual(["eﬃcient café’s"]);
    expect(matched(["Total", "5"], "| **Total** | 5 |")).toEqual(["Total", "5"]);
  });

  it("returns nothing when the quote is missing or has no comparable characters", () => {
    expect(findQuote(["The capital is Paris."], "capital is Lyon")).toEqual([]);
    expect(findQuote(["The capital"], " -- ")).toEqual([]);
    expect(findQuote([], "capital")).toEqual([]);
  });
});

describe("splitIntoSheets", () => {
  it("keeps short text on one sheet", () => {
    expect(splitIntoSheets("One\n\nTwo")).toEqual(["One\n\nTwo"]);
    expect(splitIntoSheets("  \n ")).toEqual([]);
  });

  it("starts a new sheet when one is full, without losing text", () => {
    const text = Array.from({ length: 100 }, (_, i) => `Line ${i}`).join("\n");
    const sheets = splitIntoSheets(text);
    expect(sheets).toHaveLength(3);
    expect(sheets.join("\n")).toBe(text);
  });

  it("breaks one huge paragraph between words", () => {
    const text = "word ".repeat(2000).trim();
    const sheets = splitIntoSheets(text);
    expect(sheets.length).toBeGreaterThan(1);
    expect(sheets.join(" ")).toBe(text);
  });
});
