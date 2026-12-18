export const DOCUMENT_STATUS = {
  UPLOADED: "UPLOADED",
  QUEUED: "QUEUED",
  PROCESSING: "PROCESSING",
  INDEXED: "INDEXED",
  FAILED: "FAILED",
  DELETING: "DELETING",
  DELETED: "DELETED",
} as const;

export type DocumentStatus = (typeof DOCUMENT_STATUS)[keyof typeof DOCUMENT_STATUS];

export const SOURCE_TYPES = ["pdf", "docx", "txt"] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];

export const INGESTION_RUN_STATUS = {
  QUEUED: "QUEUED",
  PROCESSING: "PROCESSING",
  SUCCEEDED: "SUCCEEDED",
  FAILED: "FAILED",
} as const;

export type IngestionRunStatus = (typeof INGESTION_RUN_STATUS)[keyof typeof INGESTION_RUN_STATUS];

/** Reasons an ingestion can fail, with a message that is safe and useful to show to the user. */
export const INGESTION_ERRORS = {
  ENQUEUE_FAILED: "We could not start processing this document. Please try again.",
  SCANNED_PDF_UNSUPPORTED:
    "This PDF looks like a scan (images without text). Scanned documents are not supported yet.",
  ENCRYPTED_PDF: "This PDF is password-protected. Remove the password and upload it again.",
  CORRUPT_FILE: "This file is damaged or could not be read.",
  TOO_MANY_PAGES: "This document has more pages than the current limit.",
  TEXT_TOO_LONG: "This document contains more text than the current limit.",
  EMPTY_DOCUMENT: "No readable text was found in this document.",
  INGESTION_FAILED: "Processing failed. Please try again later.",
} as const;

export type IngestionErrorCode = keyof typeof INGESTION_ERRORS;

export const INGESTION_QUEUE = "doc-ingestion";

export const CLEANUP_QUEUE = "doc-cleanup";

export interface CleanupJobData {
  documentId: string;
  userId: string;
  storageKey: string;
}

export interface IngestionJobData {
  documentId: string;
  userId: string;
  ingestionVersion: number;
}

export const INGESTION_STAGES = ["parsing", "chunking", "embedding", "indexing"] as const;
export type IngestionStage = (typeof INGESTION_STAGES)[number];

/** How far the current indexing attempt has got. Only present while a document is being processed. */
export interface DocumentProgress {
  stage: IngestionStage;
  /** Overall progress of the attempt, 0 to 100. */
  percent: number;
}

export interface PublicDocument {
  id: string;
  fileName: string;
  sourceType: SourceType;
  sizeBytes: number;
  status: DocumentStatus;
  errorCode: string | null;
  errorMessage: string | null;
  pageCount: number | null;
  chunkCount: number | null;
  progress?: DocumentProgress;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentPage {
  page: number;
  text: string;
}

export const DOCUMENT_PAGES_MAX_LIMIT = 200;
/** Upper bound for `?chars=`, the first-page preview used by thumbnails. */
export const DOCUMENT_PAGES_MAX_CHARS = 5000;

export interface DocumentPagesResponse {
  pages: DocumentPage[];
  /** Number of pages that have text. Pages without any text (blank or image-only) are left out. */
  total: number;
  nextOffset: number | null;
}

export interface DocumentStats {
  documents: number;
  pagesIndexed: number;
  chunks: number;
  storageBytes: number;
}
