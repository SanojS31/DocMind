import { randomBytes } from "node:crypto";
import type { Express } from "express";
import type { Response } from "supertest";
import type { Generator, Retriever } from "@docmind/ai-rag";
import {
  connectMongo,
  createRedis,
  createStorage,
  disconnectMongo,
  dropDatabase,
  type CleanupQueue,
  type IngestionQueue,
  type RedisClient,
  type Storage,
} from "@docmind/core";
import { createApp } from "../src/app.js";
import { buildConfig, loadRootEnv, type Config } from "../src/config.js";
import { createLogger } from "../src/lib/logger.js";
import { createQueues } from "../src/lib/queues.js";
import { createLimiters } from "../src/middleware/rate-limit.js";

type ConfigOverrides = Omit<Partial<Config>, "rateLimit"> & {
  rateLimit?: Partial<Config["rateLimit"]>;
};

export interface TestInfra {
  config: Config;
  redis: RedisClient;
  storage: Storage;
  queue: IngestionQueue;
  cleanupQueue: CleanupQueue;
  makeApp(
    label: string,
    overrides?: ConfigOverrides,
    extra?: {
      storage?: Storage;
      queue?: IngestionQueue;
      cleanupQueue?: CleanupQueue;
      retriever?: Retriever;
      generator?: Generator;
    },
  ): Express;
  close(): Promise<void>;
}

/** Tests wipe their queues when they finish, so never hand them the ones a real worker uses. */
export function createPrivateQueues(config: Config): ReturnType<typeof createQueues> {
  const queues = createQueues(config);
  const prefix = config.worker.queuePrefix;
  for (const queue of Object.values(queues)) {
    if (!prefix || queue.opts.prefix !== prefix) {
      throw new Error("The test queues ignore QUEUE_PREFIX and would share the real ones");
    }
  }
  return queues;
}

/**
 * Connects to the real MongoDB and Redis from `pnpm infra:up` (credentials come from the root .env).
 * Each run uses its own throw-away database and Redis key prefix.
 */
export async function startTestInfra(): Promise<TestInfra> {
  loadRootEnv();
  const runId = randomBytes(4).toString("hex");
  const base = buildConfig({
    ...process.env,
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    MONGO_URL: undefined,
    MONGO_DB: `docmind_test_${runId}`,
    JWT_ACCESS_SECRET: "integration-test-secret-integration-test-1234",
    WEB_ORIGIN: "http://localhost:3000",
    // Gemini is always faked, so make sure a real key can never be used by accident.
    GEMINI_API_KEY: "not-a-real-key",
    // A private BullMQ prefix keeps test jobs away from any real worker running against the same Redis.
    QUEUE_PREFIX: `bull-test-${runId}`,
  });

  try {
    await connectMongo(base.mongoUrl);
  } catch {
    throw new Error("Cannot reach MongoDB. Start the services first with: pnpm infra:up");
  }
  const redis = createRedis(base.redisUrl);
  redis.on("error", () => undefined);
  try {
    await redis.ping();
  } catch {
    throw new Error("Cannot reach Redis. Start the services first with: pnpm infra:up");
  }

  const storage = createStorage(base.s3);
  try {
    await storage.ensureBucket();
  } catch {
    throw new Error("Cannot reach object storage. Start the services first with: pnpm infra:up");
  }
  const { queue, cleanupQueue } = createPrivateQueues(base);

  const logger = createLogger(base);
  return {
    config: base,
    redis,
    storage,
    queue,
    cleanupQueue,
    makeApp(label, overrides = {}, extra = {}) {
      const { rateLimit, ...rest } = overrides;
      const config: Config = { ...base, ...rest, rateLimit: { ...base.rateLimit, ...rateLimit } };
      return createApp({
        config,
        logger,
        redis,
        storage: extra.storage ?? storage,
        queue: extra.queue ?? queue,
        cleanupQueue: extra.cleanupQueue ?? cleanupQueue,
        retriever: extra.retriever,
        generator: extra.generator,
        limiters: createLimiters(redis, config, `dm:test:${runId}:${label}`),
      });
    },
    async close() {
      await queue.obliterate({ force: true }).catch(() => undefined);
      await queue.close();
      await cleanupQueue.obliterate({ force: true }).catch(() => undefined);
      await cleanupQueue.close();
      storage.destroy();
      await dropDatabase();
      await disconnectMongo();
      redis.disconnect();
    },
  };
}

export function getCookies(res: Response): Record<string, string> {
  const raw = res.headers["set-cookie"] as string[] | string | undefined;
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const cookies: Record<string, string> = {};
  for (const line of list) {
    const pair = line.split(";")[0] ?? "";
    const index = pair.indexOf("=");
    if (index > 0) cookies[pair.slice(0, index)] = pair.slice(index + 1);
  }
  return cookies;
}

export function cookieHeader(cookies: Record<string, string>): string {
  return Object.entries(cookies)
    .map(([name, value]) => `${name}=${value}`)
    .join("; ");
}

export function rawSetCookies(res: Response): string[] {
  const raw = res.headers["set-cookie"] as string[] | string | undefined;
  return Array.isArray(raw) ? raw : raw ? [raw] : [];
}
