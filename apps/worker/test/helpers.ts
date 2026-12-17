import { randomBytes } from "node:crypto";
import {
  connectMongo,
  createIngestionQueue,
  createStorage,
  createVectorStore,
  Document,
  disconnectMongo,
  dropDatabase,
  ingestionJobId,
  IngestionRun,
  newObjectId,
  type IngestionQueue,
  type Storage,
  type VectorStore,
} from "@docmind/core";
import { DOCUMENT_STATUS, type IngestionJobData, type SourceType } from "@docmind/shared";
import { buildWorkerConfig, loadRootEnv, type WorkerConfig } from "../src/config.js";
import { createLogger, type Logger } from "../src/logger.js";
import type { JobLike } from "../src/processor.js";

export interface WorkerTestInfra {
  config: WorkerConfig;
  storage: Storage;
  queue: IngestionQueue;
  vectors: VectorStore;
  logger: Logger;
  close(): Promise<void>;
}

/** Real MongoDB, Redis, Qdrant and object storage from `pnpm infra:up`, each with a private database, prefix or collection. */
export async function startWorkerTestInfra(): Promise<WorkerTestInfra> {
  loadRootEnv();
  const runId = randomBytes(4).toString("hex");
  const config = buildWorkerConfig({
    ...process.env,
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    MONGO_URL: undefined,
    MONGO_DB: `docmind_wtest_${runId}`,
    QUEUE_PREFIX: `bull-wtest-${runId}`,
    QDRANT_COLLECTION_PREFIX: `docmind_wtest_${runId}`,
  });

  try {
    await connectMongo(config.mongoUrl);
  } catch {
    throw new Error("Cannot reach MongoDB. Start the services first with: pnpm infra:up");
  }
  const storage = createStorage(config.s3);
  try {
    await storage.ensureBucket();
  } catch {
    throw new Error("Cannot reach object storage. Start the services first with: pnpm infra:up");
  }
  const vectors = createVectorStore({
    url: config.qdrant.url,
    apiKey: config.qdrant.apiKey,
    collection: config.qdrant.collection,
    dimensions: config.embedding.dimensions,
  });
  try {
    await vectors.ensureCollection();
  } catch {
    throw new Error("Cannot reach Qdrant. Start the services first with: pnpm infra:up");
  }
  const queue = createIngestionQueue(config.redisUrl, { prefix: config.queuePrefix });
  return {
    config,
    storage,
    queue,
    vectors,
    logger: createLogger(config),
    async close() {
      const docs = await Document.find({});
      await Promise.allSettled(docs.map((d) => storage.delete(d.storageKey)));
      await queue.obliterate({ force: true }).catch(() => undefined);
      await queue.close();
      await vectors.dropCollection().catch(() => undefined);
      storage.destroy();
      await dropDatabase();
      await disconnectMongo();
    },
  };
}

export interface Seeded {
  documentId: string;
  userId: string;
  data: IngestionJobData;
}

/** Creates a document the way the API does: a stored file, a document record and an ingestion run. */
export async function seedDocument(
  infra: WorkerTestInfra,
  options: { sourceType: SourceType; bytes: Buffer; fileName?: string; version?: number },
): Promise<Seeded> {
  const documentId = newObjectId();
  const userId = newObjectId();
  const version = options.version ?? 1;
  const storageKey = `users/${userId}/docs/${documentId}/original`;
  await infra.storage.put(storageKey, options.bytes, "application/octet-stream");
  await Document.create({
    _id: documentId,
    userId,
    fileName: options.fileName ?? `file.${options.sourceType}`,
    sourceType: options.sourceType,
    mimeType: "application/octet-stream",
    sizeBytes: options.bytes.length,
    fileHash: randomBytes(16).toString("hex"),
    storageKey,
    status: DOCUMENT_STATUS.QUEUED,
    ingestionVersion: version,
  });
  await IngestionRun.create({ documentId, userId, version });
  return { documentId, userId, data: { documentId, userId, ingestionVersion: version } };
}

export const fakeJob = (data: IngestionJobData, attemptsMade = 0, attempts = 5): JobLike => ({
  data,
  attemptsMade,
  opts: { attempts },
});

export { ingestionJobId };

export async function waitFor<R>(
  check: () => Promise<R>,
  timeoutMs = 20_000,
): Promise<Exclude<NonNullable<R>, false>> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await check();
    if (value) return value as Exclude<NonNullable<R>, false>;
    if (Date.now() > deadline) throw new Error("Timed out waiting for condition");
    await new Promise((r) => setTimeout(r, 100));
  }
}
