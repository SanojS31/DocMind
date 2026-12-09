import { pino, type DestinationStream, type Logger } from "pino";
import type { Config } from "../config.js";

export type { Logger };

export function createLogger(
  config: Pick<Config, "env" | "logLevel">,
  destination?: DestinationStream,
): Logger {
  const options = {
    level: config.logLevel,
    // Never log credentials. Request bodies are not logged at all.
    redact: {
      paths: [
        "req.headers.cookie",
        "req.headers.authorization",
        'req.headers["x-csrf-token"]',
        'res.headers["set-cookie"]',
      ],
      censor: "[redacted]",
    },
    transport: config.env === "development" && !destination ? { target: "pino-pretty" } : undefined,
  };
  return destination ? pino(options, destination) : pino(options);
}
