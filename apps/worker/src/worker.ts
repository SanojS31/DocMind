import { Worker } from "bullmq";
import { redisConnectionOptions, type Storage } from "@docmind/core";
import { INGESTION_QUEUE, type IngestionJobData } from "@docmind/shared";
import type { WorkerConfig } from "./config.js";
import type { Logger } from "./logger.js";
import { createProcessor, type IngestionResult } from "./processor.js";

interface Deps {
  config: WorkerConfig;
  storage: Storage;
  logger: Logger;
}

export function createIngestionWorker({ config, storage, logger }: Deps) {
  const processor = createProcessor({
    storage,
    logger,
    limits: config.limits,
    chunk: config.chunk,
  });

  const worker = new Worker<IngestionJobData, IngestionResult>(
    INGESTION_QUEUE,
    (job) => processor(job),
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
