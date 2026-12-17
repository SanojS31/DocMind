import { Worker } from "bullmq";
import { createGeminiEmbedder } from "@docmind/ai-rag";
import {
  connectMongo,
  createCleanupQueue,
  createIngestionQueue,
  createRedis,
  createStorage,
  createVectorStore,
  disconnectMongo,
  redisConnectionOptions,
} from "@docmind/core";
import { CLEANUP_QUEUE, type CleanupJobData } from "@docmind/shared";
import { createIngestionWorker } from "@docmind/worker/worker";
import { createCleaner } from "@docmind/worker/cleaner";
import { createJanitor } from "@docmind/worker/janitor";
import type { WorkerConfig } from "@docmind/worker/config";
import { createApp } from "./app.js";
import { buildConfig, loadRootEnv } from "./config.js";
import { createLogger } from "./lib/logger.js";

async function main(): Promise<void> {
  loadRootEnv();
  const config = buildConfig();
  const logger = createLogger(config);

  await connectMongo(config.mongoUrl);
  const redis = createRedis(config.redisUrl);
  redis.on("error", (err: Error) => logger.error({ err }, "redis error"));

  const storage = createStorage({
    endpoint: config.s3.endpoint,
    region: config.s3.region,
    bucket: config.s3.bucket,
    accessKey: config.s3.accessKey,
    secretKey: config.s3.secretKey,
  });
  await storage.ensureBucket();
  const queue = createIngestionQueue(config.redisUrl);
  const cleanupQueue = createCleanupQueue(config.redisUrl);
  const vectors = createVectorStore({
    url: config.qdrant.url,
    apiKey: config.qdrant.apiKey ?? "",
    collection: config.qdrant.collection,
    dimensions: config.gemini.embeddingDimensions,
  });

  // --- Embedded worker ---
  const workerConfig: WorkerConfig = {
    env: config.env,
    logLevel: config.logLevel,
    mongoUrl: config.mongoUrl,
    redisUrl: config.redisUrl,
    queuePrefix: config.worker.queuePrefix,
    concurrency: config.worker.concurrency,
    s3: config.s3,
    limits: config.worker.limits,
    chunk: config.worker.chunk,
    embedding: {
      ...(config.gemini.apiKey ? { apiKey: config.gemini.apiKey } : {}),
      model: config.gemini.embeddingModel,
      dimensions: config.gemini.embeddingDimensions,
      batchSize: config.worker.embeddingBatchSize,
    },
    qdrant: {
      url: config.qdrant.url,
      apiKey: config.qdrant.apiKey ?? "",
      collection: config.qdrant.collection,
    },
    janitor: config.worker.janitor,
  };

  let ingestionWorker: Worker | undefined;
  let cleanupWorkerInstance: Worker | undefined;
  let janitorInterval: ReturnType<typeof setInterval> | undefined;

  if (config.gemini.apiKey) {
    await vectors.ensureCollection();
    const embedder = createGeminiEmbedder({
      apiKey: config.gemini.apiKey,
      model: config.gemini.embeddingModel,
      dimensions: config.gemini.embeddingDimensions,
      batchSize: config.worker.embeddingBatchSize,
    });

    ingestionWorker = createIngestionWorker({
      config: workerConfig,
      storage,
      logger,
      embedder,
      vectors,
    });

    const cleaner = createCleaner({ vectors, storage, logger });
    cleanupWorkerInstance = new Worker<CleanupJobData>(
      CLEANUP_QUEUE,
      async (job) => cleaner(job),
      {
        connection: redisConnectionOptions(config.redisUrl),
        prefix: config.worker.queuePrefix,
        concurrency: 1,
      },
    );
    cleanupWorkerInstance.on("failed", (job, err) => {
      logger.warn({ jobId: job?.id, error: err.message }, "cleanup job failed");
    });
    cleanupWorkerInstance.on("error", (err) => logger.error({ err }, "cleanup worker error"));

    const janitor = createJanitor({
      queue,
      logger,
      staleAfterMs: config.worker.janitor.staleAfterMs,
    });
    janitorInterval = setInterval(() => void janitor(), config.worker.janitor.intervalMs);

    logger.info(
      { concurrency: config.worker.concurrency, model: config.gemini.embeddingModel },
      "embedded worker started",
    );
  } else {
    logger.warn("GEMINI_API_KEY not set — ingestion worker disabled, documents will stay QUEUED");
  }

  const app = createApp({ config, logger, redis, storage, queue, cleanupQueue, vectors });
  const server = app.listen(config.port, () => {
    logger.info({ port: config.port, env: config.env }, "api listening");
  });

  const shutdown = (signal: string) => {
    logger.info({ signal }, "shutting down");
    if (janitorInterval) clearInterval(janitorInterval);
    server.close(() => {
      void Promise.allSettled([
        ingestionWorker?.close(),
        cleanupWorkerInstance?.close(),
        disconnectMongo(),
        redis.quit(),
        queue.close(),
        cleanupQueue.close(),
      ]).then(() => {
        storage.destroy();
        process.exit(0);
      });
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
