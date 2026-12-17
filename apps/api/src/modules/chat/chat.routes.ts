import { Router, type Request } from "express";
import { z } from "zod";
import { ERROR_CODES, isObjectId } from "@docmind/shared";
import type { Config } from "../../config.js";
import { AppError } from "../../lib/errors.js";
import { requireAuth } from "../../middleware/require-auth.js";
import type { ChatDeps } from "./chat.service.js";
import { createChatService } from "./chat.service.js";

const chatBodySchema = z.object({
  documentId: z.string().min(1),
  question: z.string().min(1).max(2000),
});

function userIdOf(req: Request): string {
  const id = req.auth?.userId;
  if (!id) throw new AppError(401, ERROR_CODES.UNAUTHENTICATED, "Authentication required");
  return id;
}

interface Deps extends ChatDeps {
  config: Config;
}

export function createChatRouter({ config, ...chatDeps }: Deps): Router {
  const router = Router();
  router.use(requireAuth(config));

  const chatService = createChatService(chatDeps);

  router.post("/", async (req, res) => {
    const userId = userIdOf(req);

    const parsed = chatBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: ERROR_CODES.VALIDATION_ERROR,
          message: "Invalid request",
          details: parsed.error.issues.map((i) => ({
            path: i.path.join("."),
            message: i.message,
          })),
        },
      });
      return;
    }

    const { documentId, question } = parsed.data;
    if (!isObjectId(documentId)) {
      res.status(400).json({
        error: { code: ERROR_CODES.VALIDATION_ERROR, message: "Invalid document ID" },
      });
      return;
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();

    try {
      for await (const event of chatService.ask({ userId, documentId, question })) {
        res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      }
    } catch (err) {
      chatDeps.logger.error({ err, documentId }, "chat stream error");
      res.write(
        `event: error\ndata: ${JSON.stringify({ type: "error", message: "Internal error" })}\n\n`,
      );
      res.write(`event: done\ndata: ${JSON.stringify({ type: "done" })}\n\n`);
    } finally {
      res.end();
    }
  });

  return router;
}
