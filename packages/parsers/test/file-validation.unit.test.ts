import { zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import {
  checkDocx,
  checkFileContent,
  checkPdf,
  checkTxt,
  extensionOf,
  isAcceptableMime,
} from "../src/file-validation.js";

const enc = (s: string) => new TextEncoder().encode(s);

function makeDocx(extra: Record<string, Uint8Array> = {}, withDocument = true): Buffer {
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": enc("<Types/>"),
    ...(withDocument ? { "word/document.xml": enc("<w:document/>") } : {}),
    ...extra,
  };
  return Buffer.from(zipSync(files));
}

describe("extension and mime", () => {
  it("reads the extension in lower case", () => {
    expect(extensionOf("Report.FINAL.PDF")).toBe(".pdf");
    expect(extensionOf("noextension")).toBe("");
  });

  it("accepts the expected mime or a generic one, but not another type", () => {
    expect(isAcceptableMime("pdf", "application/pdf")).toBe(true);
    expect(isAcceptableMime("pdf", "application/octet-stream")).toBe(true);
    expect(isAcceptableMime("txt", "text/plain; charset=utf-8")).toBe(true);
    expect(isAcceptableMime("pdf", "text/html")).toBe(false);
  });
});

describe("pdf", () => {
  it("accepts a PDF signature", () => {
    expect(checkPdf(Buffer.from("%PDF-1.7\n%...")).ok).toBe(true);
  });

  it("rejects other content", () => {
    expect(checkPdf(Buffer.from("hello world")).ok).toBe(false);
    expect(checkPdf(Buffer.from("MZ\x90\x00 this is an exe")).ok).toBe(false);
  });
});

describe("docx", () => {
  it("accepts a real docx structure", () => {
    expect(checkDocx(makeDocx()).ok).toBe(true);
  });

  it("rejects a zip that is not a docx", () => {
    expect(checkDocx(makeDocx({}, false)).ok).toBe(false);
  });

  it("rejects non-zip bytes", () => {
    expect(checkDocx(Buffer.from("not a zip file at all")).ok).toBe(false);
    expect(checkDocx(Buffer.alloc(0)).ok).toBe(false);
  });

  it("rejects a zip bomb based on declared uncompressed size", () => {
    const bomb = makeDocx({ "word/media/huge.bin": new Uint8Array(20 * 1024 * 1024) });
    expect(bomb.length).toBeLessThan(200 * 1024); // tiny on disk
    const result = checkDocx(bomb, { maxEntries: 100, maxUncompressedBytes: 5 * 1024 * 1024 });
    expect(result.ok).toBe(false);
  });

  it("rejects an archive with too many entries", () => {
    const many: Record<string, Uint8Array> = {};
    for (let i = 0; i < 50; i++) many[`word/part${i}.xml`] = enc("x");
    expect(checkDocx(makeDocx(many), { maxEntries: 10, maxUncompressedBytes: 1e9 }).ok).toBe(false);
  });

  it("rejects a truncated archive", () => {
    const valid = makeDocx();
    expect(checkDocx(valid.subarray(0, valid.length - 30)).ok).toBe(false);
  });
});

describe("txt", () => {
  it("accepts UTF-8 text, including a BOM and non-latin characters", () => {
    expect(checkTxt(Buffer.from("Hello, world\n")).ok).toBe(true);
    expect(checkTxt(Buffer.from("\uFEFFவணக்கம் 你好")).ok).toBe(true);
  });

  it("rejects binary content and invalid UTF-8", () => {
    expect(checkTxt(Buffer.from([0x41, 0x00, 0x42])).ok).toBe(false);
    expect(checkTxt(Buffer.from([0xff, 0xfe, 0xfd, 0x80])).ok).toBe(false);
  });
});

describe("checkFileContent", () => {
  it("dispatches by type", () => {
    expect(checkFileContent("txt", Buffer.from("fine")).ok).toBe(true);
    expect(checkFileContent("pdf", Buffer.from("fine")).ok).toBe(false);
  });
});
