import { describe, expect, it } from "vitest";
import { DEFAULT_PARSE_LIMITS } from "../src/limits.js";
import { classifyPdfError, parsePdf } from "../src/pdf.js";
import { buildPdf, prose, tableRow, type PdfLine } from "./pdf-fixture.js";

const parse = (pdf: Buffer, limits = DEFAULT_PARSE_LIMITS) => parsePdf(pdf, limits);

describe("parsePdf structure", () => {
  it("finds headings by font size and tracks page numbers", async () => {
    const pdf = buildPdf([
      [
        { text: "Annual Report", size: 22 },
        { text: "Overview", size: 15, gapBefore: 10 },
        ...prose(3),
      ],
      [{ text: "Results", size: 15 }, ...prose(3)],
    ]);
    const parsed = await parse(pdf);

    expect(parsed.pageCount).toBe(2);
    const headings = parsed.blocks.filter((b) => b.type === "heading");
    expect(headings.map((h) => [h.text, h.level, h.page])).toEqual([
      ["Annual Report", 1, 1],
      ["Overview", 2, 1],
      ["Results", 2, 2],
    ]);
    const paragraphs = parsed.blocks.filter((b) => b.type === "paragraph");
    expect(paragraphs).toHaveLength(2);
    expect(paragraphs[0]?.page).toBe(1);
    expect(paragraphs[1]?.page).toBe(2);
    expect(paragraphs[0]?.text).toContain("sentence 1 of the sample paragraph");
  });

  it("splits paragraphs at larger vertical gaps", async () => {
    const pdf = buildPdf([[...prose(2), { ...prose(1)[0]!, gapBefore: 18 }, ...prose(1)]]);
    const parsed = await parse(pdf);
    expect(parsed.blocks.filter((b) => b.type === "paragraph")).toHaveLength(2);
  });

  it("turns bullet lines into a list block", async () => {
    const pdf = buildPdf([
      [
        { text: "- first item here" },
        { text: "- second item here" },
        { text: "- third item here" },
      ],
    ]);
    const parsed = await parse(pdf);
    expect(parsed.blocks).toHaveLength(1);
    expect(parsed.blocks[0]).toMatchObject({ type: "list" });
    expect(parsed.blocks[0]?.text.split("\n")).toHaveLength(3);
  });

  it("removes repeated headers, footers and page numbers", async () => {
    const tags = ["alpha", "bravo", "charlie", "delta", "echo"];
    const pages: PdfLine[][] = tags.map((tag, i) => [
      { text: "ACME Confidential" },
      ...prose(4, tag),
      { text: `Page ${i + 1} of 5` },
    ]);
    const text = (await parse(buildPdf(pages))).blocks.map((b) => b.text).join("\n");
    expect(text).not.toContain("ACME Confidential");
    expect(text).not.toMatch(/Page \d of 5/);
    expect(text).toContain("the alpha paragraph");
    expect(text).toContain("the echo paragraph");
  });
});

describe("parsePdf header and footer detection", () => {
  it("keeps table rows at page edges even when their digit-normalised text repeats", async () => {
    const XS = [72, 170, 290, 370];
    const row = (id: string, mgr: string, staff: string, status: string): PdfLine =>
      tableRow([id, mgr, staff, status], XS);
    const pages: PdfLine[][] = [];
    for (let p = 0; p < 5; p++) {
      const rows: PdfLine[] = [];
      for (let r = 0; r < 8; r++) {
        const n = p * 8 + r + 1;
        rows.push(row(`BR-${String(n).padStart(3, "0")}`, `Manager ${n}`, String(n + 10), "Open"));
      }
      // Add a real running footer that SHOULD be stripped
      rows.push({ text: "Acme Corp Confidential" });
      rows.push({ text: `Page ${p + 1} of 5` });
      pages.push(rows);
    }
    const parsed = await parse(buildPdf(pages));
    const allText = parsed.blocks.map((b) => b.text).join("\n");
    // Every BR row must survive (none stripped as header/footer)
    for (let n = 1; n <= 40; n++) {
      expect(allText).toContain(`BR-${String(n).padStart(3, "0")}`);
    }
    // Real footers must still be stripped
    expect(allText).not.toContain("Acme Corp Confidential");
    expect(allText).not.toMatch(/Page \d of 5/);
  });

  it("keeps a heading that appears on only some pages", async () => {
    const pdf = buildPdf([
      [{ text: "Refund policy", size: 18 }, ...prose(4, "alpha")],
      [{ text: "Shipping rules", size: 18 }, ...prose(4, "bravo")],
      [{ text: "Shipping rules", size: 18 }, ...prose(4, "charlie")],
    ]);
    const headings = (await parse(pdf)).blocks
      .filter((b) => b.type === "heading")
      .map((b) => b.text);
    expect(headings).toEqual(["Refund policy", "Shipping rules", "Shipping rules"]);
  });
});

describe("parsePdf failures", () => {
  it("rejects scanned PDFs (pages without text)", async () => {
    const scanned = buildPdf([[], [], []]);
    await expect(parse(scanned)).rejects.toMatchObject({ code: "SCANNED_PDF_UNSUPPORTED" });
  });

  it("rejects documents over the page limit", async () => {
    const pdf = buildPdf([prose(3), prose(3), prose(3)]);
    await expect(parse(pdf, { ...DEFAULT_PARSE_LIMITS, maxPdfPages: 2 })).rejects.toMatchObject({
      code: "TOO_MANY_PAGES",
    });
  });

  it("rejects documents with too much text", async () => {
    const pdf = buildPdf([prose(20)]);
    await expect(parse(pdf, { ...DEFAULT_PARSE_LIMITS, maxTextChars: 300 })).rejects.toMatchObject({
      code: "TEXT_TOO_LONG",
    });
  });

  it("reports damaged files as corrupt", async () => {
    const corrupt = Buffer.from("%PDF-1.4\n1 0 obj\n<< garbage that is not a real pdf >>\n");
    await expect(parse(corrupt)).rejects.toMatchObject({ code: "CORRUPT_FILE" });
  });

  it("maps password errors to ENCRYPTED_PDF and everything else to CORRUPT_FILE", () => {
    expect(classifyPdfError({ name: "PasswordException" }).code).toBe("ENCRYPTED_PDF");
    expect(classifyPdfError({ name: "InvalidPDFException" }).code).toBe("CORRUPT_FILE");
    expect(classifyPdfError(new Error("boom")).code).toBe("CORRUPT_FILE");
  });
});
