import type { RequestHandler } from "express";
import { RateLimiterMemory, RateLimiterRedis, RateLimiterRes } from "rate-limiter-flexible";
import type { RedisClient } from "@docmind/core";
import { ERROR_CODES } from "@docmind/shared";
import type { Config, RateRule } from "../config.js";
import { AppError } from "../lib/errors.js";

export interface Limiter {
  consume(key: string): Promise<unknown>;
  delete(key: string): Promise<boolean>;
}

export interface Limiters {
  authPerIp: Limiter;
  loginPerAccount: Limiter;
  uploadPerUser: Limiter;
  chatPerUser: Limiter;
}

export function createLimiters(redis: RedisClient, config: Config, prefix = "dm:rl"): Limiters {
  const make = (name: string, rule: RateRule): Limiter => {
    const shared = {
      points: rule.points,
      duration: rule.durationSeconds,
      blockDuration: rule.blockSeconds,
    };
    return new RateLimiterRedis({
      ...shared,
      storeClient: redis,
      keyPrefix: `${prefix}:${name}`,
      // If Redis is unreachable, keep limiting in memory instead of failing open or closed.
      insuranceLimiter: new RateLimiterMemory(shared),
    });
  };
  return {
    authPerIp: make("auth-ip", config.rateLimit.authPerIp),
    loginPerAccount: make("login-account", config.rateLimit.loginPerAccount),
    uploadPerUser: make("upload-user", config.rateLimit.uploadPerUser),
    chatPerUser: make("chat-user", config.rateLimit.chatPerUser),
  };
}

/** Consumes one point and converts a limiter rejection into a 429 AppError. */
export async function consumeOrThrow(limiter: Limiter, key: string): Promise<void> {
  try {
    await limiter.consume(key);
  } catch (err) {
    if (err instanceof RateLimiterRes) {
      const retryAfter = Math.max(1, Math.ceil(err.msBeforeNext / 1000));
      throw new AppError(429, ERROR_CODES.RATE_LIMITED, "Too many requests. Try again later.", {
        details: { retryAfterSeconds: retryAfter },
        headers: { "Retry-After": String(retryAfter) },
      });
    }
    throw err;
  }
}

export function ipRateLimit(limiter: Limiter): RequestHandler {
  return async (req, _res, next) => {
    await consumeOrThrow(limiter, req.ip ?? "unknown");
    next();
  };
}
