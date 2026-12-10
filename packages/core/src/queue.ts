import { Queue, type ConnectionOptions } from "bullmq";
import { INGESTION_QUEUE, type IngestionJobData } from "@docmind/shared";

/** BullMQ manages its own Redis connections, so give it plain options instead of a client. */
export function redisConnectionOptions(url: string): ConnectionOptions {
  const parsed = new URL(url);
  return {
    host: parsed.hostname,
    port: Number(parsed.port || 6379),
    username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
    password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
  };
}

export type IngestionQueue = Queue<IngestionJobData>;

export function createIngestionQueue(
  redisUrl: string,
  options: { prefix?: string } = {},
): IngestionQueue {
  const queue = new Queue<IngestionJobData>(INGESTION_QUEUE, {
    connection: redisConnectionOptions(redisUrl),
    prefix: options.prefix,
    defaultJobOptions: {
      attempts: 5,
      backoff: { type: "exponential", delay: 5000 },
      removeOnComplete: { age: 3600, count: 1000 },
      removeOnFail: { age: 7 * 24 * 3600 },
    },
  });
  queue.on("error", () => undefined); // connection errors are surfaced by the readiness check
  return queue;
}

/** Deterministic job id, so enqueueing the same attempt twice cannot create two jobs. */
export function ingestionJobId(documentId: string, version: number): string {
  return `${documentId}_v${version}`;
}
