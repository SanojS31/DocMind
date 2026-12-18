import { Worker } from "bullmq";
import type { EmbeddingProvider } from "@docmind/ai-rag";
import { redisConnectionOptions, type Storage, type VectorStore } from "@docmind/core";
import {
  CLEANUP_QUEUE,
  INGESTION_QUEUE,
  type CleanupJobData,
  type IngestionJobData,
} from "@docmind/shared";
import { createCleaner } from "./cleaner.js";
import type { WorkerConfig } from "./config.js";
import { createIndexer, type IndexResult } from "./indexer.js";
import type { Logger } from "./logger.js";
import { createProcessor, type IngestionResult } from "./processor.js";

export type WorkerResult = IngestionResult | IndexResult;

interface Deps {
  config: WorkerConfig;
  storage: Storage;
  logger: Logger;
  /**
   * Both are needed to index. Without them the worker stops after chunking, which is how the
   * chunking tests run without an embedding service.
   */
  embedder?: EmbeddingProvider;
  vectors?: VectorStore;
}

export function createIngestionWorker({ config, storage, logger, embedder, vectors }: Deps) {
  const processor = createProcessor({
    storage,
    logger,
    limits: config.limits,
    chunk: config.chunk,
  });
  const indexer =
    embedder && vectors
      ? createIndexer({ embedder, vectors, logger, batchSize: config.embedding.batchSize })
      : null;

  const worker = new Worker<IngestionJobData, WorkerResult>(
    INGESTION_QUEUE,
    async (job) => {
      const chunked = await processor(job);
      if (chunked.status !== "chunked" || !indexer) return chunked;
      return indexer(job);
    },
    {
      connection: redisConnectionOptions(config.redisUrl),
      prefix: config.queuePrefix,
      concurrency: config.concurrency,
      // Parsing a large PDF keeps the process busy, so give each job a generous lock before it counts as stalled.
      lockDuration: 60_000,
    },
  );

  worker.on("failed", (job, err) => {
    logger.warn(
      { jobId: job?.id, attemptsMade: job?.attemptsMade, error: err.message },
      "job failed",
    );
  });
  worker.on("error", (err) => logger.error({ err }, "worker error"));
  return worker;
}

interface CleanupDeps {
  config: WorkerConfig;
  storage: Storage;
  logger: Logger;
  vectors: VectorStore;
}

export function createCleanupWorker({ config, storage, logger, vectors }: CleanupDeps) {
  const cleaner = createCleaner({ vectors, storage, logger });
  const worker = new Worker<CleanupJobData>(CLEANUP_QUEUE, async (job) => cleaner(job), {
    connection: redisConnectionOptions(config.redisUrl),
    prefix: config.queuePrefix,
    concurrency: 1,
  });
  worker.on("failed", (job, err) => {
    logger.warn({ jobId: job?.id, error: err.message }, "cleanup job failed");
  });
  worker.on("error", (err) => logger.error({ err }, "cleanup worker error"));
  return worker;
}
