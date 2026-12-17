import { pino, type Logger } from "pino";
import type { WorkerConfig } from "./config.js";

export type { Logger };

export function createLogger(config: Pick<WorkerConfig, "env" | "logLevel">): Logger {
  return pino({
    level: config.logLevel,
    base: { service: "worker" },
    transport: config.env === "development" ? { target: "pino-pretty" } : undefined,
  });
}
