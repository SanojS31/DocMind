import {
  createCleanupQueue,
  createIngestionQueue,
  type CleanupQueue,
  type IngestionQueue,
} from "@docmind/core";
import type { Config } from "../config.js";

/** Jobs only reach a worker that uses the same prefix, so both queues take it from the config. */
export function createQueues(config: Config): {
  queue: IngestionQueue;
  cleanupQueue: CleanupQueue;
} {
  const options = { prefix: config.worker.queuePrefix };
  return {
    queue: createIngestionQueue(config.redisUrl, options),
    cleanupQueue: createCleanupQueue(config.redisUrl, options),
  };
}
