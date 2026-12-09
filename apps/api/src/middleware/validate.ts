import type { RequestHandler } from "express";
import type { z } from "zod";
import { ERROR_CODES, type ValidationIssue } from "@docmind/shared";
import { AppError } from "../lib/errors.js";

export function validateBody(schema: z.ZodType): RequestHandler {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      const details: ValidationIssue[] = result.error.issues.map((i) => ({
        path: i.path.join("."),
        message: i.message,
      }));
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, "Invalid request", { details });
    }
    req.body = result.data;
    next();
  };
}
