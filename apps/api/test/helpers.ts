import { randomBytes } from "node:crypto";
import type { Express } from "express";
import type { Response } from "supertest";
import {
  connectMongo,
  createRedis,
  disconnectMongo,
  dropDatabase,
  type RedisClient,
} from "@docmind/core";
import { createApp } from "../src/app.js";
import { buildConfig, loadRootEnv, type Config } from "../src/config.js";
import { createLogger } from "../src/lib/logger.js";
import { createLimiters } from "../src/middleware/rate-limit.js";

export interface TestInfra {
  config: Config;
  redis: RedisClient;
  makeApp(label: string, overrides?: Partial<Config>): Express;
  close(): Promise<void>;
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

  const logger = createLogger(base);
  return {
    config: base,
    redis,
    makeApp(label, overrides = {}) {
      const config = { ...base, ...overrides };
      return createApp({
        config,
        logger,
        redis,
        limiters: createLimiters(redis, config, `dm:test:${runId}:${label}`),
      });
    },
    async close() {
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
