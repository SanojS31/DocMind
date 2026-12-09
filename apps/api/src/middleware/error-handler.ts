import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";
import { ERROR_CODES, type ApiErrorBody, type ErrorCode } from "@docmind/shared";
import { AppError } from "../lib/errors.js";
import type { Logger } from "../lib/logger.js";

interface Mapped {
  status: number;
  code: ErrorCode;
  message: string;
  details?: unknown;
  headers?: Record<string, string>;
}

function mapBodyParserError(err: unknown): Mapped | null {
  if (typeof err !== "object" || err === null) return null;
  const type = (err as { type?: unknown }).type;
  if (type === "entity.parse.failed") {
    return {
      status: 400,
      code: ERROR_CODES.INVALID_JSON,
      message: "Request body is not valid JSON",
    };
  }
  if (type === "entity.too.large") {
    return {
      status: 413,
      code: ERROR_CODES.PAYLOAD_TOO_LARGE,
      message: "Request body is too large",
    };
  }
  return null;
}

export const notFound: RequestHandler = (req, res) => {
  const body: ApiErrorBody = {
    error: { code: ERROR_CODES.NOT_FOUND, message: "Route not found", requestId: req.requestId },
  };
  res.status(404).json(body);
};

export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (err: unknown, req, res, next) => {
    if (res.headersSent) {
      next(err);
      return;
    }

    let mapped: Mapped | null = null;
    if (err instanceof AppError) {
      mapped = {
        status: err.status,
        code: err.code,
        message: err.message,
        details: err.details,
        headers: err.headers,
      };
    } else if (err instanceof ZodError) {
      mapped = {
        status: 400,
        code: ERROR_CODES.VALIDATION_ERROR,
        message: "Invalid request",
        details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      };
    } else {
      mapped = mapBodyParserError(err);
    }

    if (!mapped) {
      logger.error({ err, requestId: req.requestId }, "unhandled error");
      mapped = { status: 500, code: ERROR_CODES.INTERNAL_ERROR, message: "Something went wrong" };
    }

    if (mapped.headers) res.set(mapped.headers);
    const body: ApiErrorBody = {
      error: {
        code: mapped.code,
        message: mapped.message,
        requestId: req.requestId,
        ...(mapped.details !== undefined ? { details: mapped.details } : {}),
      },
    };
    res.status(mapped.status).json(body);
  };
}
