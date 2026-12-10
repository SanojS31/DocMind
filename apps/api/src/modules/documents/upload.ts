import busboy from "busboy";
import type { Request } from "express";
import { ERROR_CODES } from "@docmind/shared";
import { AppError } from "../../lib/errors.js";

export interface ParsedUpload {
  fileName: string;
  mimeType: string;
  data: Buffer;
}

/** Keeps only a safe display name. The name is never used to build a storage path. */
export function sanitizeFileName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? "";
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 200);
  return cleaned || "document";
}

/**
 * Reads a single file from a multipart/form-data request into memory, capped at maxBytes.
 * Holding the whole file lets us hash and validate it before anything is stored; the cap keeps it cheap.
 */
export function readUpload(req: Request, maxBytes: number): Promise<ParsedUpload> {
  return new Promise<ParsedUpload>((resolve, reject) => {
    const contentType = req.headers["content-type"] ?? "";
    if (!/^multipart\/form-data/i.test(contentType)) {
      reject(new AppError(400, ERROR_CODES.FILE_REQUIRED, "Send the file as multipart/form-data"));
      return;
    }
    const declared = Number(req.headers["content-length"] ?? 0);
    if (declared > maxBytes + 64 * 1024) {
      reject(tooLarge(maxBytes));
      return;
    }

    let parser: busboy.Busboy;
    try {
      parser = busboy({
        headers: req.headers,
        defParamCharset: "utf8",
        limits: { files: 1, fields: 5, parts: 6, fileSize: maxBytes, fieldSize: 1024 },
      });
    } catch {
      reject(new AppError(400, ERROR_CODES.FILE_REQUIRED, "Malformed upload"));
      return;
    }

    const chunks: Buffer[] = [];
    let fileName: string | undefined;
    let mimeType = "";
    let truncated = false;

    parser.on("file", (field, stream, info) => {
      if (field !== "file" || fileName !== undefined) {
        stream.resume();
        return;
      }
      fileName = info.filename;
      mimeType = info.mimeType;
      stream.on("data", (chunk: Buffer) => chunks.push(chunk));
      stream.on("limit", () => {
        truncated = true;
      });
    });
    parser.on("error", () =>
      reject(new AppError(400, ERROR_CODES.FILE_REQUIRED, "Malformed upload")),
    );
    parser.on("close", () => {
      if (truncated) reject(tooLarge(maxBytes));
      else if (!fileName) {
        reject(new AppError(400, ERROR_CODES.FILE_REQUIRED, 'Attach a file in the "file" field'));
      } else
        resolve({ fileName: sanitizeFileName(fileName), mimeType, data: Buffer.concat(chunks) });
    });

    req.pipe(parser);
  });
}

function tooLarge(maxBytes: number): AppError {
  const mb = Math.floor(maxBytes / (1024 * 1024));
  return new AppError(413, ERROR_CODES.FILE_TOO_LARGE, `File is larger than the ${mb} MB limit`);
}
