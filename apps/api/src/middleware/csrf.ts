import { timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";
import { COOKIE_CSRF, CSRF_HEADER, ERROR_CODES } from "@docmind/shared";
import { AppError } from "../lib/errors.js";

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Double-submit check: the csrf cookie value must be echoed in the x-csrf-token header. */
export function requireCsrf(): RequestHandler {
  return (req, _res, next) => {
    const cookie: unknown = req.cookies?.[COOKIE_CSRF];
    const header = req.header(CSRF_HEADER);
    if (typeof cookie !== "string" || !cookie || !header || !safeEqual(cookie, header)) {
      throw new AppError(403, ERROR_CODES.CSRF_INVALID, "CSRF token missing or invalid");
    }
    next();
  };
}
