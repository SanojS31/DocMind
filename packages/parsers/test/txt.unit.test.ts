import { describe, expect, it } from "vitest";
import { DEFAULT_PARSE_LIMITS } from "../src/limits.js";
import { parseTxt } from "../src/txt.js";

const parse = (text: string) => parseTxt(Buffer.from(text), DEFAULT_PARSE_LIMITS);

describe("parseTxt", () => {
  it("detects markdown, numbered and all-caps headings", () => {
    const { blocks } = parse(
      "# Title\n\nIntro paragraph here.\n\n1.2 Scope\n\nMore text.\n\nTERMS AND CONDITIONS\n\nLegal text.",
    );
    expect(blocks.filter((b) => b.type === "heading").map((b) => [b.level, b.text])).toEqual([
      [1, "Title"],
      [2, "1.2 Scope"],
      [1, "TERMS AND CONDITIONS"],
    ]);
  });

  it("joins hard-wrapped lines into one paragraph", () => {
    const { blocks } = parse("This sentence is wrapped\nacross two lines.\n\nSecond paragraph.");
    expect(blocks.map((b) => b.text)).toEqual([
      "This sentence is wrapped across two lines.",
      "Second paragraph.",
    ]);
  });

  it("keeps list items on separate lines", () => {
    const { blocks } = parse("- apples\n- pears\n- plums");
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({ type: "list", text: "- apples\n- pears\n- plums" });
  });

  it("does not treat an ordinary sentence as a heading", () => {
    const { blocks } = parse("This is just a normal sentence that ends with a period.");
    expect(blocks[0]?.type).toBe("paragraph");
  });

  it("rejects empty and oversized text", () => {
    expect(() => parse("   \n\n  ")).toThrow(/No readable text/);
    expect(() =>
      parseTxt(Buffer.from("x".repeat(1000)), { ...DEFAULT_PARSE_LIMITS, maxTextChars: 500 }),
    ).toThrow(/more text than/);
  });

  it("strips a BOM and reports the character count", () => {
    const parsed = parse("\uFEFFHello world");
    expect(parsed.blocks[0]?.text).toBe("Hello world");
    expect(parsed.characterCount).toBe(11);
    expect(parsed.pageCount).toBeNull();
  });
});
