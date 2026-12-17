import { Router, type Request } from "express";
import { z } from "zod";
import { ERROR_CODES } from "@docmind/shared";
import type { Config } from "../../config.js";
import { AppError } from "../../lib/errors.js";
import { requireCsrf } from "../../middleware/csrf.js";
import { consumeOrThrow, type Limiters } from "../../middleware/rate-limit.js";
import { requireAuth } from "../../middleware/require-auth.js";
import type { DocumentsService } from "./documents.service.js";
import { readUpload } from "./upload.js";

interface Deps {
  config: Config;
  service: DocumentsService;
  limiters: Limiters;
}

const listQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().optional(),
});

function userIdOf(req: Request): string {
  const id = req.auth?.userId;
  if (!id) throw new AppError(401, ERROR_CODES.UNAUTHENTICATED, "Authentication required");
  return id;
}

export function createDocumentsRouter({ config, service, limiters }: Deps): Router {
  const router = Router();
  router.use(requireAuth(config));

  router.post("/", requireCsrf(), async (req, res) => {
    const userId = userIdOf(req);
    await consumeOrThrow(limiters.uploadPerUser, userId);
    const file = await readUpload(req, config.uploads.maxBytes);
    const { document, deduplicated } = await service.upload(userId, file);
    res.status(deduplicated ? 200 : 202).json({ document, deduplicated });
  });

  router.get("/", async (req, res) => {
    const query = listQuery.safeParse(req.query);
    if (!query.success) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, "Invalid query", {
        details: query.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      });
    }
    res.json(await service.list(userIdOf(req), query.data));
  });

  router.get("/:id", async (req, res) => {
    res.json({ document: await service.get(userIdOf(req), String(req.params.id)) });
  });

  router.get("/:id/status", async (req, res) => {
    const doc = await service.get(userIdOf(req), String(req.params.id));
    res.json({
      id: doc.id,
      status: doc.status,
      errorCode: doc.errorCode,
      errorMessage: doc.errorMessage,
      pageCount: doc.pageCount,
    });
  });

  router.post("/:id/retry", requireCsrf(), async (req, res) => {
    res.status(202).json({ document: await service.retry(userIdOf(req), String(req.params.id)) });
  });

  router.delete("/:id", requireCsrf(), async (req, res) => {
    const doc = await service.delete(userIdOf(req), String(req.params.id));
    res.json({ document: doc });
  });

  return router;
}
