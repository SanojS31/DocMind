import type { Response } from "express";
import { API_PREFIX, COOKIE_ACCESS, COOKIE_CSRF, COOKIE_REFRESH } from "@docmind/shared";
import type { Config } from "../../config.js";

const REFRESH_PATH = `${API_PREFIX}/auth`;

export interface SessionTokens {
  accessToken: string;
  refreshToken: string;
  csrfToken: string;
}

export function setAuthCookies(res: Response, config: Config, tokens: SessionTokens): void {
  const base = { secure: config.cookieSecure, sameSite: "lax" as const };
  res.cookie(COOKIE_ACCESS, tokens.accessToken, {
    ...base,
    httpOnly: true,
    path: "/",
    maxAge: config.accessTtlSeconds * 1000,
  });
  // The refresh cookie is only sent to the auth endpoints, never to the rest of the API.
  res.cookie(COOKIE_REFRESH, tokens.refreshToken, {
    ...base,
    httpOnly: true,
    path: REFRESH_PATH,
    maxAge: config.refreshTtlSeconds * 1000,
  });
  // Readable by the frontend on purpose: it copies this value into the x-csrf-token header.
  res.cookie(COOKIE_CSRF, tokens.csrfToken, {
    ...base,
    httpOnly: false,
    path: "/",
    maxAge: config.refreshTtlSeconds * 1000,
  });
}

export function clearAuthCookies(res: Response, config: Config): void {
  const base = { secure: config.cookieSecure, sameSite: "lax" as const };
  res.clearCookie(COOKIE_ACCESS, { ...base, httpOnly: true, path: "/" });
  res.clearCookie(COOKIE_REFRESH, { ...base, httpOnly: true, path: REFRESH_PATH });
  res.clearCookie(COOKIE_CSRF, { ...base, httpOnly: false, path: "/" });
}
