import { createHash, randomBytes } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { isObjectId } from "@docmind/shared";
import type { Config } from "../../config.js";

const ISSUER = "docmind-api";
const AUDIENCE = "docmind-web";

type TokenConfig = Pick<Config, "jwtAccessSecret" | "accessTtlSeconds">;

function key(config: Pick<Config, "jwtAccessSecret">): Uint8Array {
  return new TextEncoder().encode(config.jwtAccessSecret);
}

export async function signAccessToken(config: TokenConfig, userId: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt(now)
    .setExpirationTime(now + config.accessTtlSeconds)
    .sign(key(config));
}

export async function verifyAccessToken(
  config: Pick<Config, "jwtAccessSecret">,
  token: string,
): Promise<{ userId: string }> {
  const { payload } = await jwtVerify(token, key(config), {
    issuer: ISSUER,
    audience: AUDIENCE,
    algorithms: ["HS256"],
  });
  if (!payload.sub || !isObjectId(payload.sub)) throw new Error("Invalid subject");
  return { userId: payload.sub };
}

/** Opaque, random refresh token. The raw value goes to the client; only its hash is stored. */
export function generateRefreshToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashRefreshToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

export function generateCsrfToken(): string {
  return randomBytes(24).toString("base64url");
}
