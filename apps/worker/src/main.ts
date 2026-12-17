import { createGeminiEmbedder } from "@docmind/ai-rag";
import { connectMongo, createStorage, createVectorStore, disconnectMongo } from "@docmind/core";
import { buildWorkerConfig, loadRootEnv } from "./config.js";
import { createLogger } from "./logger.js";
import { createIngestionWorker } from "./worker.js";

async function main(): Promise<void> {
  loadRootEnv();
  const config = buildWorkerConfig();
  const logger = createLogger(config);

  const { apiKey, model, dimensions, batchSize } = config.embedding;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not set. Add it to .env (get a key from Google AI Studio).");
  }

  await connectMongo(config.mongoUrl);
  const storage = createStorage(config.s3);
  await storage.ensureBucket();

  // Fail at start-up, not on the first document, if the vector database is unreachable or misconfigured.
  const vectors = createVectorStore({
    url: config.qdrant.url,
    apiKey: config.qdrant.apiKey,
    collection: config.qdrant.collection,
    dimensions,
  });
  await vectors.ensureCollection();
  const embedder = createGeminiEmbedder({ apiKey, model, dimensions, batchSize });

  const worker = createIngestionWorker({ config, storage, logger, embedder, vectors });
  logger.info(
    { concurrency: config.concurrency, model, dimensions, collection: vectors.collection },
    "worker started",
  );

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
