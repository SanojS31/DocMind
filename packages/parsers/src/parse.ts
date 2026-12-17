import type { ParsedDocument, SourceType } from "@docmind/shared";
import { parseDocx } from "./docx.js";
import { ParseError } from "./errors.js";
import { DEFAULT_PARSE_LIMITS, type ParseLimits } from "./limits.js";
import { parsePdf } from "./pdf.js";
import { parseTxt } from "./txt.js";

/** Extracts structured text from a stored file. Throws ParseError for problems with the file itself. */
export async function parseDocument(
  type: SourceType,
  data: Buffer,
  limits: ParseLimits = DEFAULT_PARSE_LIMITS,
): Promise<ParsedDocument> {
  const parsed =
    type === "pdf"
      ? await parsePdf(data, limits)
      : type === "docx"
        ? parseDocx(data, limits)
        : parseTxt(data, limits);
  if (parsed.characterCount > limits.maxTextChars) throw new ParseError("TEXT_TOO_LONG");
  return parsed;
}
