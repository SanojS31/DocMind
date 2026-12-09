import type { RequestHandler } from "express";
import { COOKIE_ACCESS, ERROR_CODES } from "@docmind/shared";
import type { Config } from "../config.js";
import { AppError } from "../lib/errors.js";
import { verifyAccessToken } from "../modules/auth/tokens.js";

export function requireAuth(config: Config): RequestHandler {
  return async (req, _res, next) => {
    const token: unknown = req.cookies?.[COOKIE_ACCESS];
    if (typeof token !== "string" || !token) {
      throw new AppError(401, ERROR_CODES.UNAUTHENTICATED, "Authentication required");
    }
    try {
      req.auth = await verifyAccessToken(config, token);
    } catch {
      throw new AppError(401, ERROR_CODES.UNAUTHENTICATED, "Authentication required");
    }
    next();
  };
}
