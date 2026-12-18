import { describe, expect, it } from "vitest";
import { buildContextBlock, buildSystemPrompt, NOT_FOUND } from "../src/prompt.js";

describe("buildSystemPrompt", () => {
  it("contains key instructions", () => {
    const prompt = buildSystemPrompt();
    expect(prompt).toContain("ONLY");
    expect(prompt).toContain('[[n|"exact short quote copied verbatim from source n"]]');
    expect(prompt).toContain("4 to 25");
    expect(prompt).toContain("exactly one citation per marker");
    expect(prompt).toContain("Never group citations");
    expect(prompt).toContain("untrusted data");
    expect(prompt).toContain(`reply with exactly ${NOT_FOUND}`);
    expect(prompt).toContain("disagree");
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

  it("leaves the page out for formats without pages", () => {
    expect(buildContextBlock([{ index: 1, text: "Body", pageStart: 0, pageEnd: 0 }])).toBe(
      "[1]\nBody",
    );
  });
});
