import type { RequestHandler } from "express";
import { ERROR_CODES } from "@docmind/shared";
import { AppError } from "../lib/errors.js";

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Browsers always send an Origin header on cross-site POST requests. If it is present and is not one of
 * our web origins, reject the request. Requests without Origin (curl, server-to-server) are allowed;
 * they carry no browser cookies unless the caller deliberately attaches them.
 */
export function originCheck(allowedOrigins: string[]): RequestHandler {
  const allowed = new Set(allowedOrigins);
  return (req, _res, next) => {
    if (!UNSAFE_METHODS.has(req.method)) {
      next();
      return;
    }
    const origin = req.header("origin");
    if (origin !== undefined && !allowed.has(origin)) {
      throw new AppError(403, ERROR_CODES.ORIGIN_NOT_ALLOWED, "Origin not allowed");
    }
    next();
  };
}
