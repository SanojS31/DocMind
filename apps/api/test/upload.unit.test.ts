import { describe, expect, it } from "vitest";
import { sanitizeFileName } from "../src/modules/documents/upload.js";

describe("sanitizeFileName", () => {
  it("keeps normal names", () => {
    expect(sanitizeFileName("Quarterly report.pdf")).toBe("Quarterly report.pdf");
  });

  it("drops any directory part", () => {
    expect(sanitizeFileName("../../etc/passwd")).toBe("passwd");
    expect(sanitizeFileName("C:\\Users\\me\\notes.txt")).toBe("notes.txt");
  });

  it("removes control characters and limits the length", () => {
    expect(sanitizeFileName("bad\u0000name\n.txt")).toBe("badname.txt");
    expect(sanitizeFileName("a".repeat(500) + ".pdf").length).toBeLessThanOrEqual(200);
  });

  it("falls back to a default for empty names", () => {
    expect(sanitizeFileName("")).toBe("document");
    expect(sanitizeFileName("/")).toBe("document");
  });
});
