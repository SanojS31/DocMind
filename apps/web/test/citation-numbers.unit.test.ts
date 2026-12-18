import { describe, expect, it } from "vitest";
import {
  CITATION_MARK,
  groupSources,
  numberCitations,
  placeCitations,
  quoteKey,
  withFoundPages,
} from "../src/lib/citation-numbers";
import type { Citation } from "../src/lib/hooks/use-chat";

const cite = (index: number, quote: string, page: number | null = 1): Citation => ({
  index,
  chunkId: `c${index}`,
  documentId: "d",
  page,
  quote,
});

const numbersOf = (citations: Citation[]) => numberCitations(citations).map((c) => c.number);

/** The answer as the reader sees it, with citation marks written as [1,2]. */
const shown = (text: string, citations: Citation[]) =>
  placeCitations(text, numberCitations(citations)).replace(new RegExp(CITATION_MARK, "g"), "[$1]");

describe("numberCitations", () => {
  it("gives different quotes from the same chunk their own numbers", () => {
    expect(numbersOf([cite(1, "alpha one"), cite(1, "beta two"), cite(1, "gamma three")])).toEqual([
      1, 2, 3,
    ]);
  });

  it("reuses the number of a repeated quote, whatever its case, spacing or markdown", () => {
    expect(
      numbersOf([cite(1, "Alpha one"), cite(1, "beta two"), cite(1, "**alpha**  one")]),
    ).toEqual([1, 2, 1]);
  });

  it("keeps the same words from different chunks apart", () => {
    expect(numbersOf([cite(1, "alpha one"), cite(2, "alpha one")])).toEqual([1, 2]);
  });

  it("numbers by appearance, not by chunk index", () => {
    expect(numbersOf([cite(5, "alpha"), cite(2, "beta"), cite(4, "gamma")])).toEqual([1, 2, 3]);
  });
});

describe("placeCitations", () => {
  it("shows per-quote numbers for repeated chunk indexes", () => {
    expect(
      shown("A [1]. B [1]. C [1].", [cite(1, "alpha"), cite(1, "beta"), cite(1, "alpha")]),
    ).toBe("A [1]. B [2]. C [1].");
  });

  it("renumbers out-of-order indexes", () => {
    expect(shown("A [5]. B [2].", [cite(5, "alpha"), cite(2, "beta")])).toBe("A [1]. B [2].");
  });

  it("collapses adjacent duplicates and joins adjacent different numbers", () => {
    const [a, b, c] = [cite(1, "alpha"), cite(1, "beta"), cite(2, "gamma")];
    expect(shown("A [1]. B [1][1].", [a, b, b])).toBe("A [1]. B [2].");
    expect(shown("A [1]. B [1][2].", [a, b, c])).toBe("A [1]. B [2,3].");
    expect(shown("A [1]. B [1] [2], [1].", [a, b, c, a])).toBe("A [1]. B [1,2,3].");
  });

  it("does not join markers that text or a line break separates", () => {
    const citations = [cite(1, "alpha"), cite(2, "beta")];
    expect(shown("A [1] and [2]", citations)).toBe("A [1] and [2]");
    expect(shown("- A [1]\n- [2] B", citations)).toBe("- A [1]\n- [2] B");
  });

  it("leaves numbers without a citation as plain text", () => {
    const text = placeCitations("See [12] and [1].", numberCitations([cite(1, "alpha")]));
    expect(text).toContain("See [12] and ");
    expect(text).not.toContain("[1]");
  });
});

describe("groupSources", () => {
  it("groups by page, lists each number once and keeps the order of appearance", () => {
    const groups = groupSources(
      numberCitations([
        cite(3, "alpha", 4),
        cite(1, "beta", 2),
        cite(2, "gamma", 4),
        cite(3, "alpha", 4),
      ]),
    );
    expect(groups.map((g) => [g.page, g.quotes.map((q) => q.number)])).toEqual([
      [4, [1, 3]],
      [2, [2]],
    ]);
  });

  it("groups by passage when there are no pages", () => {
    const groups = groupSources(
      numberCitations([cite(1, "alpha", null), cite(2, "beta", null), cite(1, "gamma", null)]),
    );
    expect(groups.map((g) => g.quotes.map((q) => q.number))).toEqual([[1, 3], [2]]);
  });
});

describe("withFoundPages", () => {
  const citations = [cite(1, "alpha", 4), cite(1, "beta", 4), cite(2, "alpha", 4)];
  const rows = (found: [Citation, number][]) =>
    groupSources(
      numberCitations(
        withFoundPages(citations, new Map(found.map(([c, page]) => [quoteKey(c), page]))),
      ),
    ).map((g) => [g.page, g.quotes.map((q) => q.number)]);

  it("changes nothing while no quote was found elsewhere", () => {
    expect(rows([])).toEqual([[4, [1, 2, 3]]]);
  });

  it("moves only the quote that was found to a row with its real page", () => {
    expect(rows([[cite(1, "**Beta**", 4), 5]])).toEqual([
      [4, [1, 3]],
      [5, [2]],
    ]);
  });

  it("relabels the row when all its quotes were found on another page", () => {
    expect(rows(citations.map((c) => [c, 5]))).toEqual([[5, [1, 2, 3]]]);
  });
});
