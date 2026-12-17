import { connectMongo, createStorage, disconnectMongo } from "@docmind/core";
import { buildWorkerConfig, loadRootEnv } from "./config.js";
import { createLogger } from "./logger.js";
import { createIngestionWorker } from "./worker.js";

async function main(): Promise<void> {
  loadRootEnv();
  const config = buildWorkerConfig();
  const logger = createLogger(config);

  await connectMongo(config.mongoUrl);
  const storage = createStorage(config.s3);
  await storage.ensureBucket();

  const worker = createIngestionWorker({ config, storage, logger });
  logger.info({ concurrency: config.concurrency }, "worker started");

  const shutdown = (signal: string) => {
    logger.info({ signal }, "shutting down");
    // Lets running jobs finish; anything unfinished is recovered by BullMQ's stalled-job check.
    void worker
      .close()
      .then(() => Promise.allSettled([disconnectMongo()]))
      .then(() => {
        storage.destroy();
        process.exit(0);
      });
    setTimeout(() => process.exit(1), 30_000).unref();
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
