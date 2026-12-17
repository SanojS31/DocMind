import {
  connectMongo,
  createCleanupQueue,
  createIngestionQueue,
  createRedis,
  createStorage,
  createVectorStore,
  disconnectMongo,
} from "@docmind/core";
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

  const app = createApp({ config, logger, redis, storage, queue, cleanupQueue, vectors });
  const server = app.listen(config.port, () => {
    logger.info({ port: config.port, env: config.env }, "api listening");
  });

  const shutdown = (signal: string) => {
    logger.info({ signal }, "shutting down");
    server.close(() => {
      void Promise.allSettled([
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
