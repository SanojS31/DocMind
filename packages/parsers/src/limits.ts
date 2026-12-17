export interface ParseLimits {
  maxPdfPages: number;
  /** Maximum characters of extracted text, for every format. */
  maxTextChars: number;
  /** Hard cap on the real (not declared) size of word/document.xml after decompression. */
  maxDocxXmlBytes: number;
}

export const DEFAULT_PARSE_LIMITS: ParseLimits = {
  maxPdfPages: 200,
  maxTextChars: 800_000,
  maxDocxXmlBytes: 40 * 1024 * 1024,
};
