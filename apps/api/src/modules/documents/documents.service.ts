import { createHash } from "node:crypto";
import {
  Document,
  DocumentChunk,
  IngestionRun,
  cleanupJobId,
  ingestionJobId,
  newObjectId,
  type CleanupQueue,
  type IngestionQueue,
  type Storage,
} from "@docmind/core";
import {
  checkFileContent,
  EXTENSION_TO_TYPE,
  extensionOf,
  isAcceptableMime,
  MIME_BY_TYPE,
} from "@docmind/parsers";
import {
  DOCUMENT_STATUS,
  ERROR_CODES,
  INGESTION_ERRORS,
  INGESTION_RUN_STATUS,
  isObjectId,
  type DocumentPage,
  type DocumentPagesResponse,
  type DocumentStats,
  type IngestionStage,
  type PublicDocument,
  type SourceType,
} from "@docmind/shared";
import type { Config } from "../../config.js";
import { AppError } from "../../lib/errors.js";
import type { Logger } from "../../lib/logger.js";
import { buildPages, countPages, type StoredChunk } from "./pages.js";
import type { ParsedUpload } from "./upload.js";

interface DocLike {
  id: string;
  fileName: string;
  sourceType: SourceType;
  sizeBytes: number;
  status: PublicDocument["status"];
  errorCode?: string | null;
  errorMessage?: string | null;
  pageCount?: number | null;
  chunkCount?: number | null;
  progress?: { stage: string; percent: number } | null;
  createdAt: Date;
  updatedAt: Date;
}

const ACTIVE_STATUSES: readonly string[] = [DOCUMENT_STATUS.QUEUED, DOCUMENT_STATUS.PROCESSING];

export function toPublicDocument(doc: DocLike): PublicDocument {
  const progress =
    doc.progress && ACTIVE_STATUSES.includes(doc.status)
      ? { stage: doc.progress.stage as IngestionStage, percent: doc.progress.percent }
      : undefined;
  return {
    id: doc.id,
    fileName: doc.fileName,
    sourceType: doc.sourceType,
    sizeBytes: doc.sizeBytes,
    status: doc.status,
    errorCode: doc.errorCode ?? null,
    errorMessage: doc.errorMessage ?? null,
    pageCount: doc.pageCount ?? null,
    chunkCount: doc.chunkCount ?? null,
    ...(progress ? { progress } : {}),
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

/** `inline` keeps PDFs viewable in the browser; the UTF-8 form preserves non-ASCII file names. */
export function inlineDisposition(fileName: string): string {
  const ascii = fileName.replace(/[^\x20-\x7e]|["\\]/g, "_");
  const encoded = encodeURIComponent(fileName).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `inline; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

const CHUNK_TEXT_FIELDS = { _id: 0, chunkIndex: 1, text: 1, pageStart: 1, pageEnd: 1 } as const;
const CHUNK_LAYOUT_FIELDS = { _id: 0, chunkIndex: 1, pageStart: 1, pageEnd: 1 } as const;
/** Chunks fetched per round trip while building a preview; a few chunks usually cover page 1. */
const PREVIEW_BATCH = 4;

interface ChunkRow {
  chunkIndex: number;
  text?: string;
  pageStart?: number | null;
  pageEnd?: number | null;
}

const toStoredChunk = (c: ChunkRow): StoredChunk => ({
  chunkIndex: c.chunkIndex,
  text: c.text ?? "",
  pageStart: c.pageStart ?? null,
  pageEnd: c.pageEnd ?? null,
});

/**
 * The first `chars` characters of the first page, reading only as many chunks as that needs.
 * The page total comes from page numbers alone, so no other chunk text is loaded.
 */
async function firstPagePreview(
  filter: { documentId: string; ingestionVersion: number },
  chars: number,
): Promise<DocumentPagesResponse> {
  const layout = await DocumentChunk.find(filter, CHUNK_LAYOUT_FIELDS).lean();
  const head: StoredChunk[] = [];
  let pages: DocumentPage[] = [];
  for (let skip = 0; skip < layout.length; skip += PREVIEW_BATCH) {
    const batch = await DocumentChunk.find(filter, CHUNK_TEXT_FIELDS)
      .sort({ chunkIndex: 1 })
      .skip(skip)
      .limit(PREVIEW_BATCH)
      .lean();
    head.push(...batch.map(toStoredChunk));
    pages = buildPages(head);
    // A second page means the first one is complete.
    if (pages.length > 1 || (pages[0]?.text.length ?? 0) >= chars) break;
  }
  const first = pages[0];
  return {
    pages: first ? [{ page: first.page, text: first.text.slice(0, chars).trimEnd() }] : [],
    total: countPages(layout.map(toStoredChunk)),
    nextOffset: null,
  };
}

const notFound = () => new AppError(404, ERROR_CODES.NOT_FOUND, "Document not found");
const notReady = () =>
  new AppError(
    409,
    ERROR_CODES.INVALID_STATE,
    "Document is not ready yet. Wait for indexing to finish.",
  );

function isDuplicateKeyError(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: unknown }).code === 11000;
}

interface Deps {
  config: Config;
  storage: Storage;
  queue: IngestionQueue;
  cleanupQueue: CleanupQueue;
  logger: Logger;
}

export function createDocumentsService({ config, storage, queue, cleanupQueue, logger }: Deps) {
  async function findOwned(userId: string, id: string) {
    if (!isObjectId(id)) throw notFound();
    const doc = await Document.findOne({ _id: id, userId });
    if (!doc) throw notFound();
    return doc;
  }

  /** Starts a new indexing attempt: bump the version, record the run, and put a job on the queue. */
  async function enqueue(documentId: string, userId: string) {
    const doc = await Document.findOneAndUpdate(
      { _id: documentId, userId },
      {
        $inc: { ingestionVersion: 1 },
        $set: {
          status: DOCUMENT_STATUS.QUEUED,
          errorCode: null,
          errorMessage: null,
          progress: null,
        },
      },
      { returnDocument: "after" },
    );
    if (!doc) throw notFound();
    const version = doc.ingestionVersion;

    try {
      await IngestionRun.create({ documentId, userId, version });
      await queue.add(
        "ingest",
        { documentId, userId, ingestionVersion: version },
        { jobId: ingestionJobId(documentId, version) },
      );
    } catch (err) {
      logger.error({ err, documentId }, "could not enqueue ingestion");
      await IngestionRun.updateOne(
        { documentId, version },
        {
          $set: {
            status: INGESTION_RUN_STATUS.FAILED,
            errorCode: "ENQUEUE_FAILED",
            finishedAt: new Date(),
          },
        },
      );
      return Document.findByIdAndUpdate(
        documentId,
        {
          $set: {
            status: DOCUMENT_STATUS.FAILED,
            errorCode: "ENQUEUE_FAILED",
            errorMessage: INGESTION_ERRORS.ENQUEUE_FAILED,
          },
        },
        { returnDocument: "after" },
      );
    }
    return doc;
  }

  return {
    async upload(
      userId: string,
      file: ParsedUpload,
    ): Promise<{ document: PublicDocument; deduplicated: boolean }> {
      const sourceType = EXTENSION_TO_TYPE[extensionOf(file.fileName)];
      if (!sourceType || !isAcceptableMime(sourceType, file.mimeType)) {
        throw new AppError(
          415,
          ERROR_CODES.UNSUPPORTED_FILE_TYPE,
          "Only PDF, DOCX and TXT files are supported",
        );
      }
      if (file.data.length === 0) {
        throw new AppError(422, ERROR_CODES.FILE_INVALID, "The file is empty");
      }
      const content = checkFileContent(sourceType, file.data);
      if (!content.ok) throw new AppError(422, ERROR_CODES.FILE_INVALID, content.reason);

      const fileHash = createHash("sha256").update(file.data).digest("hex");
      const existing = await Document.findOne({ userId, fileHash });
      if (existing) return { document: toPublicDocument(existing), deduplicated: true };

      if ((await Document.countDocuments({ userId })) >= config.uploads.maxDocsPerUser) {
        throw new AppError(
          409,
          ERROR_CODES.QUOTA_EXCEEDED,
          `You can keep up to ${config.uploads.maxDocsPerUser} documents. Delete one to upload another.`,
        );
      }

      // Claim the hash first. If two identical uploads race, the unique index lets only one continue.
      const id = newObjectId();
      const storageKey = `users/${userId}/docs/${id}/original`;
      let created;
      try {
        created = await Document.create({
          _id: id,
          userId,
          fileName: file.fileName,
          sourceType,
          mimeType: MIME_BY_TYPE[sourceType],
          sizeBytes: file.data.length,
          fileHash,
          storageKey,
        });
      } catch (err) {
        if (isDuplicateKeyError(err)) {
          const winner = await Document.findOne({ userId, fileHash });
          if (winner) return { document: toPublicDocument(winner), deduplicated: true };
        }
        throw err;
      }

      try {
        await storage.put(storageKey, file.data, MIME_BY_TYPE[sourceType]);
      } catch (err) {
        logger.error({ err, documentId: id }, "could not store uploaded file");
        await Document.deleteOne({ _id: id });
        throw new AppError(
          503,
          ERROR_CODES.STORAGE_UNAVAILABLE,
          "File storage is unavailable. Try again shortly.",
        );
      }

      const queued = (await enqueue(created.id, userId)) ?? created;
      return { document: toPublicDocument(queued), deduplicated: false };
    },

    async list(userId: string, options: { limit: number; cursor?: string }) {
      const filter =
        options.cursor && isObjectId(options.cursor)
          ? { userId, _id: { $lt: options.cursor } }
          : { userId };
      const docs = await Document.find(filter)
        .sort({ _id: -1 })
        .limit(options.limit + 1);
      const page = docs.slice(0, options.limit);
      return {
        documents: page.map(toPublicDocument),
        nextCursor: docs.length > options.limit ? (page[page.length - 1]?.id ?? null) : null,
      };
    },

    async get(userId: string, id: string): Promise<PublicDocument> {
      return toPublicDocument(await findOwned(userId, id));
    },

    async openFile(userId: string, id: string) {
      const doc = await findOwned(userId, id);
      if (doc.status !== DOCUMENT_STATUS.INDEXED) throw notReady();
      let stored;
      try {
        stored = await storage.stream(doc.storageKey);
      } catch (err) {
        logger.error({ err, documentId: id }, "could not read stored file");
        throw new AppError(
          503,
          ERROR_CODES.STORAGE_UNAVAILABLE,
          "File storage is unavailable. Try again shortly.",
        );
      }
      const mime = MIME_BY_TYPE[doc.sourceType];
      return {
        ...stored,
        fileName: doc.fileName,
        contentType: doc.sourceType === "txt" ? `${mime}; charset=utf-8` : mime,
      };
    },

    async pages(
      userId: string,
      id: string,
      options: { offset: number; limit: number; chars?: number },
    ): Promise<DocumentPagesResponse> {
      const doc = await findOwned(userId, id);
      if (doc.status !== DOCUMENT_STATUS.INDEXED) throw notReady();
      const filter = { documentId: doc.id, ingestionVersion: doc.activeIngestionVersion };
      if (options.chars !== undefined) return firstPagePreview(filter, options.chars);

      const chunks = await DocumentChunk.find(filter, CHUNK_TEXT_FIELDS).lean();
      const all = buildPages(chunks.map(toStoredChunk));
      const end = options.offset + options.limit;
      return {
        pages: all.slice(options.offset, end),
        total: all.length,
        nextOffset: end < all.length ? end : null,
      };
    },

    async stats(userId: string): Promise<DocumentStats> {
      const docs = await Document.find(
        { userId, status: { $nin: [DOCUMENT_STATUS.DELETING, DOCUMENT_STATUS.DELETED] } },
        { status: 1, pageCount: 1, chunkCount: 1, sizeBytes: 1 },
      ).lean();
      const indexed = docs.filter((d) => d.status === DOCUMENT_STATUS.INDEXED);
      return {
        documents: docs.length,
        pagesIndexed: indexed.reduce((sum, d) => sum + (d.pageCount ?? 0), 0),
        chunks: indexed.reduce((sum, d) => sum + (d.chunkCount ?? 0), 0),
        storageBytes: docs.reduce((sum, d) => sum + d.sizeBytes, 0),
      };
    },

    async delete(userId: string, id: string): Promise<PublicDocument> {
      const doc = await findOwned(userId, id);
      if (doc.status === DOCUMENT_STATUS.DELETING || doc.status === DOCUMENT_STATUS.DELETED) {
        throw new AppError(409, ERROR_CODES.INVALID_STATE, "Document is already being deleted");
      }
      const previousStatus = doc.status;
      await Document.updateOne({ _id: id, userId }, { $set: { status: DOCUMENT_STATUS.DELETING } });
      try {
        await cleanupQueue.add(
          "cleanup",
          { documentId: id, userId, storageKey: doc.storageKey },
          { jobId: cleanupJobId(id) },
        );
      } catch (err) {
        logger.error({ err, documentId: id }, "could not enqueue cleanup");
        await Document.updateOne({ _id: id, userId }, { $set: { status: previousStatus } });
        throw err;
      }
      const updated = await Document.findOne({ _id: id, userId });
      return toPublicDocument(updated ?? doc);
    },

    async retry(userId: string, id: string): Promise<PublicDocument> {
      const doc = await findOwned(userId, id);
      if (doc.status !== DOCUMENT_STATUS.FAILED && doc.status !== DOCUMENT_STATUS.UPLOADED) {
        throw new AppError(
          409,
          ERROR_CODES.INVALID_STATE,
          `A document in status ${doc.status} cannot be retried`,
        );
      }
      const queued = (await enqueue(doc.id, userId)) ?? doc;
      return toPublicDocument(queued);
    },
  };
}

export type DocumentsService = ReturnType<typeof createDocumentsService>;
