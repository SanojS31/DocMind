import { describe, expect, it } from "vitest";
import { buildContextBlock, buildSystemPrompt } from "../src/prompt.js";

describe("buildSystemPrompt", () => {
  it("contains key instructions", () => {
    const prompt = buildSystemPrompt();
    expect(prompt).toContain("ONLY");
    expect(prompt).toContain("[1]");
    expect(prompt).toContain("cite");
    expect(prompt).toContain("don't have enough information");
  });
});

describe("buildContextBlock", () => {
  it("formats chunks with page numbers, section titles and separators", () => {
    const block = buildContextBlock([
      { index: 1, text: "First chunk text", pageStart: 1, pageEnd: 1, sectionTitle: "Intro" },
      { index: 2, text: "Second chunk text", pageStart: 3, pageEnd: 5 },
    ]);

    expect(block).toContain("[1]");
    expect(block).toContain("[2]");
    expect(block).toContain("Page 1");
    expect(block).toContain("Section: Intro");
    expect(block).toContain("Pages 3–5");
    expect(block).toContain("---");
    expect(block).toContain("First chunk text");
    expect(block).toContain("Second chunk text");
    // The second chunk has no section title, so only one "Section:" should appear
    expect(block.match(/Section:/g)).toHaveLength(1);
  });
});
