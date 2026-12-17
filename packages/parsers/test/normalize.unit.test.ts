import { describe, expect, it } from "vitest";
import { dehyphenate, normalizeText } from "../src/normalize.js";

describe("normalizeText", () => {
  it("expands ligatures and removes invisible characters", () => {
    expect(normalizeText("o\uFB03ce \uFB01le\u00ad name\u200b")).toBe("office file name");
  });

  it("normalizes line endings, spaces and blank lines", () => {
    expect(normalizeText("a  b\t c\r\n\r\n\r\n\r\nd \n e")).toBe("a b c\n\nd\ne");
  });

  it("removes control characters but keeps tabs and newlines as whitespace", () => {
    expect(normalizeText("a\u0000b\u0007c\nd")).toBe("abc\nd");
  });

  it("keeps non-latin text intact", () => {
    expect(normalizeText("வணக்கம்  உலகம்")).toBe("வணக்கம் உலகம்");
  });
});

describe("dehyphenate", () => {
  it("joins words split across lines, but not real dashes", () => {
    expect(dehyphenate("exam-\nple text")).toBe("example text");
    expect(dehyphenate("well-known\nfact")).toBe("well-known\nfact");
    expect(dehyphenate("range 1-\n2")).toBe("range 1-\n2");
  });
});
