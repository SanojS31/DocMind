import { UnrecoverableError, type Job } from "bullmq";
import { chunkBlocks, type ChunkOptions } from "@docmind/ai-rag";
import { Document, DocumentChunk, IngestionRun, type Storage } from "@docmind/core";
import { ParseError, parseDocument, type ParseLimits } from "@docmind/parsers";
import {
  DOCUMENT_STATUS,
  INGESTION_ERRORS,
  INGESTION_RUN_STATUS,
  type IngestionErrorCode,
  type IngestionJobData,
} from "@docmind/shared";
import type { Logger } from "./logger.js";
import { setProgress, STAGE_START } from "./progress.js";

export interface ProcessorDeps {
  storage: Storage;
  logger: Logger;
  limits: ParseLimits;
  chunk: ChunkOptions;
}

export type IngestionResult =
  | { status: "chunked"; chunkCount: number; pageCount: number | null }
  | {
      status: "skipped";
      reason: "document_missing" | "document_deleted" | "stale_version" | "superseded";
    };

/** The parts of a BullMQ job the processor uses, so tests can call it without a queue. */
export type JobLike = Pick<Job<IngestionJobData>, "data" | "attemptsMade" | "opts">;

const INSERT_BATCH = 200;

export function createProcessor({ storage, logger, limits, chunk }: ProcessorDeps) {
  async function markFailed(
    documentId: string,
    version: number,
    code: IngestionErrorCode,
  ): Promise<void> {
    await DocumentChunk.deleteMany({ documentId, ingestionVersion: version });
    await Document.updateOne(
      { _id: documentId, ingestionVersion: version, status: DOCUMENT_STATUS.PROCESSING },
      {
        $set: {
          status: DOCUMENT_STATUS.FAILED,
          errorCode: code,
          errorMessage: INGESTION_ERRORS[code],
          progress: null,
        },
      },
    );
    await IngestionRun.updateOne(
      { documentId, version },
      {
        $set: {
          status: INGESTION_RUN_STATUS.FAILED,
          errorCode: code,
          errorMessage: INGESTION_ERRORS[code],
          finishedAt: new Date(),
        },
      },
    );
  }

  return async function process(job: JobLike): Promise<IngestionResult> {
    const { documentId, userId, ingestionVersion: version } = job.data;
    const log = logger.child({ documentId, version });

    const doc = await Document.findOne({ _id: documentId, userId });
    if (!doc) return { status: "skipped", reason: "document_missing" };
    if (doc.status === DOCUMENT_STATUS.DELETING || doc.status === DOCUMENT_STATUS.DELETED) {
      return { status: "skipped", reason: "document_deleted" };
    }
    // A newer attempt exists (for example after a retry), so this job is out of date.
    if (doc.ingestionVersion !== version) return { status: "skipped", reason: "stale_version" };

    const attempt = job.attemptsMade + 1;
    const maxAttempts = job.opts.attempts ?? 1;
    const started = Date.now();
    log.info({ attempt, maxAttempts, sourceType: doc.sourceType }, "ingestion started");

    await Document.updateOne(
      { _id: documentId, ingestionVersion: version },
      {
        $set: {
          status: DOCUMENT_STATUS.PROCESSING,
          errorCode: null,
          errorMessage: null,
          progress: { stage: "parsing", percent: STAGE_START.parsing },
        },
      },
    );
    // Only the first attempt sets startedAt; retries keep it.
    await IngestionRun.updateOne(
      { documentId, version, startedAt: null },
      { $set: { startedAt: new Date() } },
    );
    await IngestionRun.updateOne(
      { documentId, version },
      { $set: { status: INGESTION_RUN_STATUS.PROCESSING, stage: "PARSING", attempts: attempt } },
    );

    try {
      const bytes = await storage.get(doc.storageKey);
      const parsed = await parseDocument(doc.sourceType, bytes, limits);
      await setProgress(documentId, version, "chunking");
      const chunks = chunkBlocks(parsed.blocks, chunk);
      if (chunks.length === 0) throw new ParseError("EMPTY_DOCUMENT");

      // Writing the chunks is idempotent: a retry or a recovered crash replaces this version's chunks.
      await DocumentChunk.deleteMany({ documentId, ingestionVersion: version });
      for (let i = 0; i < chunks.length; i += INSERT_BATCH) {
        await DocumentChunk.insertMany(
          chunks
            .slice(i, i + INSERT_BATCH)
            .map((c) => ({ ...c, documentId, userId, ingestionVersion: version })),
        );
      }

      // If the document was deleted or re-queued while we worked, throw this attempt's output away.
      const stillWanted = await Document.updateOne(
        { _id: documentId, ingestionVersion: version, status: DOCUMENT_STATUS.PROCESSING },
        {
          $set: {
            pageCount: parsed.pageCount,
            chunkCount: chunks.length,
            progress: { stage: "embedding", percent: STAGE_START.embedding },
          },
        },
      );
      if (stillWanted.matchedCount === 0) {
        await DocumentChunk.deleteMany({ documentId, ingestionVersion: version });
        log.warn("document changed during processing; output discarded");
        return { status: "skipped", reason: "superseded" };
      }

      await IngestionRun.updateOne(
        { documentId, version },
        { $set: { stage: "CHUNKED", chunkCount: chunks.length } },
      );
      log.info(
        { chunkCount: chunks.length, pageCount: parsed.pageCount, ms: Date.now() - started },
        "document chunked",
      );
      return { status: "chunked", chunkCount: chunks.length, pageCount: parsed.pageCount };
    } catch (err) {
      if (err instanceof ParseError) {
        // A problem with the file itself. Retrying cannot fix it, so fail now with a clear reason.
        log.warn({ code: err.code }, "document rejected");
        await markFailed(documentId, version, err.code);
        throw new UnrecoverableError(err.code);
      }
      // Something temporary (storage, database, memory). BullMQ retries with backoff.
      log.error({ err, attempt, maxAttempts }, "ingestion attempt failed");
      if (attempt >= maxAttempts) await markFailed(documentId, version, "INGESTION_FAILED");
      throw err;
    }
  };
}
