import { Document, IngestionRun, ingestionJobId, type IngestionQueue } from "@docmind/core";
import { DOCUMENT_STATUS, INGESTION_RUN_STATUS } from "@docmind/shared";
import type { Logger } from "./logger.js";

export interface JanitorDeps {
  queue: IngestionQueue;
  logger: Logger;
  staleAfterMs?: number;
}

export function createJanitor({ queue, logger, staleAfterMs = 10 * 60_000 }: JanitorDeps) {
  return async function sweep(): Promise<number> {
    const cutoff = new Date(Date.now() - staleAfterMs);
    const stuck = await Document.find({
      status: { $in: [DOCUMENT_STATUS.QUEUED, DOCUMENT_STATUS.PROCESSING] },
      updatedAt: { $lt: cutoff },
    }).lean();

    let requeued = 0;
    for (const doc of stuck) {
      try {
        const version = doc.ingestionVersion;
        await IngestionRun.updateOne(
          {
            documentId: doc._id,
            version,
            status: { $in: [INGESTION_RUN_STATUS.QUEUED, INGESTION_RUN_STATUS.PROCESSING] },
          },
          {
            $set: {
              status: INGESTION_RUN_STATUS.FAILED,
              errorCode: "STALE",
              finishedAt: new Date(),
            },
          },
        );
        const newVersion = version + 1;
        await Document.updateOne(
          { _id: doc._id },
          {
            $set: {
              ingestionVersion: newVersion,
              status: DOCUMENT_STATUS.QUEUED,
              errorCode: null,
              errorMessage: null,
            },
          },
        );
        await IngestionRun.create({
          documentId: doc._id,
          userId: doc.userId,
          version: newVersion,
        });
        await queue.add(
          "ingest",
          {
            documentId: String(doc._id),
            userId: String(doc.userId),
            ingestionVersion: newVersion,
          },
          { jobId: ingestionJobId(String(doc._id), newVersion) },
        );
        requeued++;
      } catch (err) {
        logger.warn({ err, documentId: doc._id }, "janitor could not re-queue stuck document");
      }
    }
    if (requeued > 0)
      logger.info({ requeued, total: stuck.length }, "janitor swept stuck documents");
    return requeued;
  };
}
