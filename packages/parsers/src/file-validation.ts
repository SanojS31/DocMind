import type { SourceType } from "@docmind/shared";

export const EXTENSION_TO_TYPE: Record<string, SourceType> = {
  ".pdf": "pdf",
  ".docx": "docx",
  ".txt": "txt",
};

export const MIME_BY_TYPE: Record<SourceType, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
};

export function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot < 0 ? "" : fileName.slice(dot).toLowerCase();
}

/** Browsers sometimes send a generic type, so application/octet-stream is accepted; the bytes decide. */
export function isAcceptableMime(type: SourceType, declared: string): boolean {
  const mime = declared.split(";")[0]?.trim().toLowerCase() ?? "";
  return mime === MIME_BY_TYPE[type] || mime === "application/octet-stream";
}

export type CheckResult = { ok: true } | { ok: false; reason: string };

export interface DocxLimits {
  maxEntries: number;
  maxUncompressedBytes: number;
}

export const DEFAULT_DOCX_LIMITS: DocxLimits = {
  maxEntries: 2000,
  maxUncompressedBytes: 200 * 1024 * 1024,
};

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;

interface ZipEntry {
  name: string;
  uncompressedSize: number;
  encrypted: boolean;
}

/** Reads the ZIP central directory without decompressing anything. Returns null if it is not a valid ZIP. */
export function readZipDirectory(buf: Buffer, maxEntries: number): ZipEntry[] | null {
  if (buf.length < 22) return null;
  let eocd = -1;
  const lowest = Math.max(0, buf.length - 22 - 0xffff);
  for (let i = buf.length - 22; i >= lowest; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIGNATURE) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;

  const total = buf.readUInt16LE(eocd + 10);
  const dirOffset = buf.readUInt32LE(eocd + 16);
  if (total === 0xffff || dirOffset === 0xffffffff) return null; // ZIP64 is not supported
  if (total > maxEntries) return null;

  const entries: ZipEntry[] = [];
  let offset = dirOffset;
  for (let i = 0; i < total; i++) {
    if (offset + 46 > buf.length || buf.readUInt32LE(offset) !== CENTRAL_SIGNATURE) return null;
    const flags = buf.readUInt16LE(offset + 8);
    const uncompressedSize = buf.readUInt32LE(offset + 24);
    const nameLength = buf.readUInt16LE(offset + 28);
    const extraLength = buf.readUInt16LE(offset + 30);
    const commentLength = buf.readUInt16LE(offset + 32);
    const nameEnd = offset + 46 + nameLength;
    if (nameEnd > buf.length) return null;
    entries.push({
      name: buf.toString("utf8", offset + 46, nameEnd),
      uncompressedSize,
      encrypted: (flags & 1) === 1,
    });
    offset = nameEnd + extraLength + commentLength;
  }
  return entries;
}

export function checkPdf(buf: Buffer): CheckResult {
  const head = buf.subarray(0, 1024).toString("latin1");
  return head.includes("%PDF-")
    ? { ok: true }
    : { ok: false, reason: "The file content is not a PDF." };
}

export function checkDocx(buf: Buffer, limits: DocxLimits = DEFAULT_DOCX_LIMITS): CheckResult {
  const notDocx = { ok: false as const, reason: "The file content is not a valid DOCX document." };
  if (buf.length < 4 || buf.readUInt32LE(0) !== 0x04034b50) return notDocx;

  const entries = readZipDirectory(buf, limits.maxEntries);
  if (!entries) return notDocx;
  if (entries.some((e) => e.encrypted)) {
    return { ok: false, reason: "Encrypted or password-protected documents are not supported." };
  }
  const total = entries.reduce((sum, e) => sum + e.uncompressedSize, 0);
  if (total > limits.maxUncompressedBytes) {
    return { ok: false, reason: "The document expands to an unsafe size." };
  }
  const names = new Set(entries.map((e) => e.name));
  if (!names.has("word/document.xml") || !names.has("[Content_Types].xml")) return notDocx;
  return { ok: true };
}

export function checkTxt(buf: Buffer): CheckResult {
  if (buf.includes(0)) return { ok: false, reason: "The file is binary, not plain text." };
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return { ok: false, reason: "The text file must be UTF-8 encoded." };
  }
  return { ok: true };
}

export function checkFileContent(type: SourceType, buf: Buffer): CheckResult {
  switch (type) {
    case "pdf":
      return checkPdf(buf);
    case "docx":
      return checkDocx(buf);
    case "txt":
      return checkTxt(buf);
  }
}
