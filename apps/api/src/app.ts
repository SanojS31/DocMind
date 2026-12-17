import cookieParser from "cookie-parser";
import cors from "cors";
import express, { Router, type Express } from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import type { CleanupQueue, IngestionQueue, RedisClient, Storage } from "@docmind/core";
import { API_PREFIX, CSRF_HEADER } from "@docmind/shared";
import type { Config } from "./config.js";
import type { Logger } from "./lib/logger.js";
import { errorHandler, notFound } from "./middleware/error-handler.js";
import { originCheck } from "./middleware/origin-check.js";
import { createLimiters, type Limiters } from "./middleware/rate-limit.js";
import { requestId } from "./middleware/request-id.js";
import { createAuthRouter } from "./modules/auth/auth.routes.js";
import { createAuthService } from "./modules/auth/auth.service.js";
import { createDocumentsRouter } from "./modules/documents/documents.routes.js";
import { createDocumentsService } from "./modules/documents/documents.service.js";
import { createHealthRouter } from "./modules/health/health.routes.js";

export interface AppDeps {
  config: Config;
  logger: Logger;
  redis: RedisClient;
  storage: Storage;
  queue: IngestionQueue;
  cleanupQueue: CleanupQueue;
  limiters?: Limiters;
}

export function createApp({
  config,
  logger,
  redis,
  storage,
  queue,
  cleanupQueue,
  limiters,
}: AppDeps): Express {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", config.trustProxy);

  app.use(requestId());
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => (req as express.Request).requestId,
      autoLogging: { ignore: (req) => req.url?.endsWith("/health") ?? false },
    }),
  );
  app.use(helmet());
  app.use(
    cors({
      origin: config.webOrigins,
      credentials: true,
      allowedHeaders: ["content-type", CSRF_HEADER, "x-request-id"],
      exposedHeaders: ["x-request-id", "retry-after"],
    }),
  );
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());
  app.use(originCheck(config.webOrigins));

  const allLimiters = limiters ?? createLimiters(redis, config);
  const api = Router();
  api.use(createHealthRouter({ redis, storage }));
  api.use(
    "/auth",
    createAuthRouter({
      config,
      service: createAuthService(config, logger),
      limiters: allLimiters,
    }),
  );
  api.use(
    "/documents",
    createDocumentsRouter({
      config,
      service: createDocumentsService({ config, storage, queue, cleanupQueue, logger }),
      limiters: allLimiters,
    }),
  );
  app.use(API_PREFIX, api);

  app.use(notFound);
  app.use(errorHandler(logger));
  return app;
}
