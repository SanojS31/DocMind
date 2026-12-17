import { zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { extractDocumentXml, parseDocx } from "../src/docx.js";
import { ParseError } from "../src/errors.js";
import { DEFAULT_PARSE_LIMITS } from "../src/limits.js";

const enc = (s: string) => new TextEncoder().encode(s);
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

const para = (text: string, style?: string, extra = "") =>
  `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/>${extra}</w:pPr>` : extra ? `<w:pPr>${extra}</w:pPr>` : ""}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;

function docx(body: string): Buffer {
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${body}</w:body></w:document>`;
  return Buffer.from(
    zipSync({ "[Content_Types].xml": enc("<Types/>"), "word/document.xml": enc(xml) }),
  );
}

const parse = (buf: Buffer, limits = DEFAULT_PARSE_LIMITS) => parseDocx(buf, limits);

describe("parseDocx structure", () => {
  it("reads headings from paragraph styles and keeps order", () => {
    const parsed = parse(
      docx(
        para("Contract", "Title") +
          para("Payment terms", "Heading1") +
          para("Invoices are due in 30 days.") +
          para("Late fees", "Heading2") +
          para("A fee of 2% applies."),
      ),
    );
    expect(parsed.blocks.map((b) => [b.type, b.level ?? null, b.text])).toEqual([
      ["heading", 1, "Contract"],
      ["heading", 1, "Payment terms"],
      ["paragraph", null, "Invoices are due in 30 days."],
      ["heading", 2, "Late fees"],
      ["paragraph", null, "A fee of 2% applies."],
    ]);
    expect(parsed.pageCount).toBeNull();
    expect(parsed.blocks.every((b) => b.page === null)).toBe(true);
  });

  it("merges numbered paragraphs into one list and decodes entities", () => {
    const num = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>';
    const parsed = parse(
      docx(para("Tom &amp; Jerry", undefined, num) + para("Second item", undefined, num)),
    );
    expect(parsed.blocks).toHaveLength(1);
    expect(parsed.blocks[0]).toMatchObject({ type: "list", text: "Tom & Jerry\nSecond item" });
  });

  it("turns tables into rows with cells separated by a bar", () => {
    const cell = (t: string) => `<w:tc>${para(t)}</w:tc>`;
    const table = `<w:tbl><w:tr>${cell("Plan")}${cell("Price")}</w:tr><w:tr>${cell("Basic")}${cell("$5")}</w:tr></w:tbl>`;
    const parsed = parse(docx(para("Pricing", "Heading1") + table));
    expect(parsed.blocks[1]).toMatchObject({ type: "table", text: "Plan | Price\nBasic | $5" });
  });

  it("ignores deleted text, and reads hyperlinks, tabs, breaks and content controls", () => {
    const body =
      `<w:p><w:r><w:t>Keep</w:t></w:r><w:del><w:r><w:delText>REMOVED</w:delText></w:r></w:del>` +
      `<w:hyperlink><w:r><w:t xml:space="preserve"> link</w:t></w:r></w:hyperlink><w:r><w:tab/><w:t>tab</w:t></w:r></w:p>` +
      `<w:sdt><w:sdtContent>${para("Inside a content control")}</w:sdtContent></w:sdt>`;
    const text = parse(docx(body))
      .blocks.map((b) => b.text)
      .join("|");
    expect(text).toBe("Keep link tab|Inside a content control");
    expect(text).not.toContain("REMOVED");
  });

  it("uses the outline level when a style name is custom", () => {
    const parsed = parse(docx(para("Custom", "MyStyle", '<w:outlineLvl w:val="1"/>')));
    expect(parsed.blocks[0]).toMatchObject({ type: "heading", level: 2 });
  });
});

describe("parseDocx failures", () => {
  it("rejects a document without text", () => {
    expect(() => parse(docx("<w:p/>"))).toThrow(/No readable text/);
  });

  it("rejects documents with too much text", () => {
    const big = para("x".repeat(2000));
    expect(() => parse(docx(big), { ...DEFAULT_PARSE_LIMITS, maxTextChars: 500 })).toThrow(
      /more text than/,
    );
  });

  it("reports non-zip bytes and a missing document part as corrupt", () => {
    expect(() => parse(Buffer.from("definitely not a zip"))).toThrowError(ParseError);
    const noDocument = Buffer.from(zipSync({ "[Content_Types].xml": enc("<Types/>") }));
    expect(() => parse(noDocument)).toThrow(/damaged/);
  });
});

describe("zip bombs", () => {
  const bigXml = `<w:document ${NS}><w:body>${"<w:p><w:r><w:t>aaaaaaaaaaaaaaaaaaaaaaaa</w:t></w:r></w:p>".repeat(200_000)}</w:body></w:document>`;

  function forgedBomb(): Buffer {
    const buf = Buffer.from(
      zipSync({ "[Content_Types].xml": enc("<Types/>"), "word/document.xml": enc(bigXml) }),
    );
    // Overwrite the declared uncompressed size with a tiny number in both the local and central headers.
    for (let i = 0; i < buf.length - 4; i++) {
      const sig = buf.readUInt32LE(i);
      if (sig === 0x04034b50 && buf.toString("utf8", i + 30, i + 30 + 17) === "word/document.xml") {
        buf.writeUInt32LE(100, i + 22);
      }
      if (sig === 0x02014b50 && buf.toString("utf8", i + 46, i + 46 + 17) === "word/document.xml") {
        buf.writeUInt32LE(100, i + 24);
      }
    }
    return buf;
  }

  it("caps the real decompressed size even when the declared size is forged", () => {
    const bomb = forgedBomb();
    expect(bomb.length).toBeLessThan(200_000); // tiny on disk, megabytes when expanded
    expect(() => extractDocumentXml(new Uint8Array(bomb), 1024 * 1024)).toThrowError(ParseError);
    try {
      extractDocumentXml(new Uint8Array(bomb), 1024 * 1024);
    } catch (err) {
      expect((err as ParseError).code).toBe("TEXT_TOO_LONG");
    }
  });

  it("passes the same file when the cap is large enough", () => {
    const real = Buffer.from(
      zipSync({ "[Content_Types].xml": enc("<Types/>"), "word/document.xml": enc(bigXml) }),
    );
    expect(extractDocumentXml(new Uint8Array(real), 50 * 1024 * 1024)).toContain("aaaa");
  });
});
