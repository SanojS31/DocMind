import { describe, expect, it } from "vitest";
import {
  generateCsrfToken,
  generateRefreshToken,
  hashRefreshToken,
  signAccessToken,
  verifyAccessToken,
} from "../src/modules/auth/tokens.js";

const SECRET = "unit-test-secret-unit-test-secret-1234";
const USER_ID = "64b7f0f2a1b2c3d4e5f60718";
const config = { jwtAccessSecret: SECRET, accessTtlSeconds: 900 };

describe("access tokens", () => {
  it("round-trips the user id", async () => {
    const token = await signAccessToken(config, USER_ID);
    expect(await verifyAccessToken(config, token)).toEqual({ userId: USER_ID });
  });

  it("rejects an expired token", async () => {
    const token = await signAccessToken({ ...config, accessTtlSeconds: -10 }, USER_ID);
    await expect(verifyAccessToken(config, token)).rejects.toThrow();
  });

  it("rejects a token signed with another secret", async () => {
    const token = await signAccessToken({ ...config, jwtAccessSecret: "x".repeat(40) }, USER_ID);
    await expect(verifyAccessToken(config, token)).rejects.toThrow();
  });

  it("rejects a tampered token", async () => {
    const token = await signAccessToken(config, USER_ID);
    const [header, payload, signature] = token.split(".");
    const forged = `${header}.${payload}x.${signature}`;
    await expect(verifyAccessToken(config, forged)).rejects.toThrow();
  });

  it("rejects a subject that is not a valid user id", async () => {
    const token = await signAccessToken(config, "not-an-object-id");
    await expect(verifyAccessToken(config, token)).rejects.toThrow();
  });
});

describe("refresh and csrf tokens", () => {
  it("generates unique, long random refresh tokens", () => {
    const a = generateRefreshToken();
    const b = generateRefreshToken();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(43);
  });

  it("hashes deterministically and never returns the raw value", () => {
    const raw = generateRefreshToken();
    expect(hashRefreshToken(raw)).toBe(hashRefreshToken(raw));
    expect(hashRefreshToken(raw)).not.toContain(raw);
    expect(hashRefreshToken(raw)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("generates csrf tokens", () => {
    expect(generateCsrfToken()).not.toBe(generateCsrfToken());
  });
});
