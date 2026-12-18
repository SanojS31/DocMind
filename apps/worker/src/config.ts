import { existsSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { resolveDeprecatedEnv, vectorCollectionName } from "@docmind/core";

/** Loads the repository-level .env file if it exists. Variables already set in the environment win. */
export function loadRootEnv(): void {
  const file = path.resolve(import.meta.dirname, "../../../.env");
  if (existsSync(file)) process.loadEnvFile(file);
}

// An empty value in .env (for example `GEMINI_API_KEY=`) means "not set".
const optionalText = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() ? v.trim() : undefined));

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),

  MONGO_URL: z.string().optional(),
  MONGO_ROOT_USER: z.string().optional(),
  MONGO_ROOT_PASSWORD: z.string().optional(),
  MONGO_HOST: z.string().default("127.0.0.1"),
  MONGO_PORT: z.coerce.number().int().default(27018),
  MONGO_DB: z.string().default("docmind"),

  REDIS_URL: z.string().optional(),
  REDIS_PASSWORD: z.string().optional(),
  REDIS_HOST: z.string().default("127.0.0.1"),
  REDIS_PORT: z.coerce.number().int().default(6379),

  S3_ENDPOINT: z.string().default("http://127.0.0.1:9000"),
  S3_REGION: z.string().default("us-east-1"),
  S3_BUCKET: z.string().default("docmind-raw"),
  S3_ACCESS_KEY: z.string().min(1, "is required"),
  S3_SECRET_KEY: z.string().min(8, "must be at least 8 characters"),

  QDRANT_URL: z.string().default("http://127.0.0.1:6333"),
  QDRANT_API_KEY: z.string().min(1, "is required"),
  QDRANT_COLLECTION_PREFIX: z.string().min(1).default("docmind"),

  GEMINI_API_KEY: optionalText,
  GEMINI_EMBEDDING_MODEL: z.string().min(1).default("gemini-embedding-001"),
  GEMINI_EMBEDDING_DIMS: z.coerce.number().int().min(64).max(3072).default(768),
  EMBED_BATCH_SIZE: z.coerce.number().int().min(1).max(100).default(16),

  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(2),
  QUEUE_PREFIX: z.string().optional(),
  JANITOR_INTERVAL_MS: z.coerce.number().int().min(5000).default(60_000),
  JANITOR_STALE_AFTER_MS: z.coerce.number().int().min(30_000).default(600_000),
  MAX_PDF_PAGES: z.coerce.number().int().positive().default(200),
  MAX_TEXT_CHARS: z.coerce.number().int().positive().default(800_000),
  CHUNK_TARGET_TOKENS: z.coerce.number().int().min(100).default(800),
  CHUNK_OVERLAP_TOKENS: z.coerce.number().int().min(0).default(120),
  CHUNK_MIN_TOKENS: z.coerce.number().int().min(0).default(250),
});

export interface WorkerConfig {
  /** Messages about deprecated variables, logged at start-up. */
  envWarnings: string[];
  env: "development" | "test" | "production";
  logLevel: string;
  mongoUrl: string;
  redisUrl: string;
  queuePrefix?: string;
  concurrency: number;
  s3: { endpoint: string; region: string; bucket: string; accessKey: string; secretKey: string };
  limits: { maxPdfPages: number; maxTextChars: number; maxDocxXmlBytes: number };
  chunk: { targetTokens: number; overlapTokens: number; minTokens: number };
  /** The API key is optional here so tests can run without one; the worker process itself requires it. */
  embedding: { apiKey?: string; model: string; dimensions: number; batchSize: number };
  qdrant: { url: string; apiKey: string; collection: string };
  janitor: { intervalMs: number; staleAfterMs: number };
}

export function buildWorkerConfig(env: NodeJS.ProcessEnv = process.env): WorkerConfig {
  const resolved = resolveDeprecatedEnv(env);
  const parsed = envSchema.safeParse(resolved.env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map(
      (i) => `  - ${i.path.join(".") || "(env)"}: ${i.message}`,
    );
    throw new Error(`Invalid environment configuration:\n${lines.join("\n")}`);
  }
  const e = parsed.data;
  if (e.CHUNK_OVERLAP_TOKENS >= e.CHUNK_TARGET_TOKENS) {
    throw new Error(
      "Invalid environment configuration:\n  - CHUNK_OVERLAP_TOKENS: must be smaller than CHUNK_TARGET_TOKENS",
    );
  }

  const mongoUrl =
    e.MONGO_URL ??
    (e.MONGO_ROOT_USER && e.MONGO_ROOT_PASSWORD
      ? `mongodb://${encodeURIComponent(e.MONGO_ROOT_USER)}:${encodeURIComponent(e.MONGO_ROOT_PASSWORD)}@${e.MONGO_HOST}:${e.MONGO_PORT}/${e.MONGO_DB}?authSource=admin`
      : `mongodb://${e.MONGO_HOST}:${e.MONGO_PORT}/${e.MONGO_DB}`);

  const redisUrl =
    e.REDIS_URL ??
    (e.REDIS_PASSWORD
      ? `redis://:${encodeURIComponent(e.REDIS_PASSWORD)}@${e.REDIS_HOST}:${e.REDIS_PORT}`
      : `redis://${e.REDIS_HOST}:${e.REDIS_PORT}`);

  return {
    envWarnings: resolved.warnings,
    env: e.NODE_ENV,
    logLevel: e.LOG_LEVEL,
    mongoUrl,
    redisUrl,
    queuePrefix: e.QUEUE_PREFIX || undefined,
    concurrency: e.WORKER_CONCURRENCY,
    s3: {
      endpoint: e.S3_ENDPOINT,
      region: e.S3_REGION,
      bucket: e.S3_BUCKET,
      accessKey: e.S3_ACCESS_KEY,
      secretKey: e.S3_SECRET_KEY,
    },
    limits: {
      maxPdfPages: e.MAX_PDF_PAGES,
      maxTextChars: e.MAX_TEXT_CHARS,
      maxDocxXmlBytes: 40 * 1024 * 1024,
    },
    chunk: {
      targetTokens: e.CHUNK_TARGET_TOKENS,
      overlapTokens: e.CHUNK_OVERLAP_TOKENS,
      minTokens: e.CHUNK_MIN_TOKENS,
    },
    embedding: {
      ...(e.GEMINI_API_KEY ? { apiKey: e.GEMINI_API_KEY } : {}),
      model: e.GEMINI_EMBEDDING_MODEL,
      dimensions: e.GEMINI_EMBEDDING_DIMS,
      batchSize: e.EMBED_BATCH_SIZE,
    },
    qdrant: {
      url: e.QDRANT_URL,
      apiKey: e.QDRANT_API_KEY,
      collection: vectorCollectionName(
        e.QDRANT_COLLECTION_PREFIX,
        e.GEMINI_EMBEDDING_MODEL,
        e.GEMINI_EMBEDDING_DIMS,
      ),
    },
    janitor: {
      intervalMs: e.JANITOR_INTERVAL_MS,
      staleAfterMs: e.JANITOR_STALE_AFTER_MS,
    },
  };
}
