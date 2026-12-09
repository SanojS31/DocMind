import { connectMongo, createRedis, disconnectMongo } from "@docmind/core";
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

  const app = createApp({ config, logger, redis });
  const server = app.listen(config.port, () => {
    logger.info({ port: config.port, env: config.env }, "api listening");
  });

  const shutdown = (signal: string) => {
    logger.info({ signal }, "shutting down");
    server.close(() => {
      void Promise.allSettled([disconnectMongo(), redis.quit()]).then(() => process.exit(0));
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
