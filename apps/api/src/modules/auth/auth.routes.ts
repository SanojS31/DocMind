import { Router, type Request } from "express";
import {
  COOKIE_REFRESH,
  ERROR_CODES,
  loginSchema,
  registerSchema,
  type LoginInput,
  type RegisterInput,
} from "@docmind/shared";
import type { Config } from "../../config.js";
import { AppError } from "../../lib/errors.js";
import { requireCsrf } from "../../middleware/csrf.js";
import { consumeOrThrow, ipRateLimit, type Limiters } from "../../middleware/rate-limit.js";
import { requireAuth } from "../../middleware/require-auth.js";
import { validateBody } from "../../middleware/validate.js";
import type { AuthService, SessionContext } from "./auth.service.js";
import { clearAuthCookies, setAuthCookies } from "./cookies.js";

interface Deps {
  config: Config;
  service: AuthService;
  limiters: Limiters;
}

function sessionContext(req: Request): SessionContext {
  return { ip: req.ip, userAgent: req.header("user-agent") };
}

export function createAuthRouter({ config, service, limiters }: Deps): Router {
  const router = Router();

  router.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  router.use(ipRateLimit(limiters.authPerIp));

  router.post("/register", validateBody(registerSchema), async (req, res) => {
    const session = await service.register(req.body as RegisterInput, sessionContext(req));
    setAuthCookies(res, config, session);
    res.status(201).json({ user: session.user, csrfToken: session.csrfToken });
  });

  router.post("/login", validateBody(loginSchema), async (req, res) => {
    const input = req.body as LoginInput;
    const limitKey = `${req.ip ?? "unknown"}:${input.email}`;
    await consumeOrThrow(limiters.loginPerAccount, limitKey);
    const session = await service.login(input, sessionContext(req));
    await limiters.loginPerAccount.delete(limitKey);
    setAuthCookies(res, config, session);
    res.json({ user: session.user, csrfToken: session.csrfToken });
  });

  router.post("/refresh", requireCsrf(), async (req, res) => {
    const raw: unknown = req.cookies?.[COOKIE_REFRESH];
    if (typeof raw !== "string" || !raw) {
      throw new AppError(
        401,
        ERROR_CODES.INVALID_REFRESH_TOKEN,
        "Session expired. Please sign in again.",
      );
    }
    const session = await service.refresh(raw, sessionContext(req));
    setAuthCookies(res, config, session);
    res.json({ user: session.user, csrfToken: session.csrfToken });
  });

  router.post("/logout", requireCsrf(), async (req, res) => {
    const raw: unknown = req.cookies?.[COOKIE_REFRESH];
    await service.logout(typeof raw === "string" ? raw : undefined);
    clearAuthCookies(res, config);
    res.status(204).end();
  });

  router.get("/me", requireAuth(config), async (req, res) => {
    const user = await service.getUser(req.auth?.userId ?? "");
    res.json({ user });
  });

  return router;
}
