import { INGESTION_ERRORS, type IngestionErrorCode } from "@docmind/shared";

/** A permanent problem with the file itself. Retrying will not help, so the worker fails fast. */
export class ParseError extends Error {
  readonly code: IngestionErrorCode;

  constructor(code: IngestionErrorCode) {
    super(INGESTION_ERRORS[code]);
    this.name = "ParseError";
    this.code = code;
  }
}
