import { describe, expect, it } from "vitest";
import { buildWorkerConfig } from "@docmind/worker/config";
import { buildConfig, toWorkerConfig } from "../src/config.js";

const SECRET = "a-long-enough-secret-for-the-config-test";
const KEYS = {
  S3_ACCESS_KEY: "local-access",
  S3_SECRET_KEY: "local-secret-key",
  GEMINI_API_KEY: "gemini-key",
};

describe("buildConfig", () => {
  it("applies defaults", () => {
    const config = buildConfig({ JWT_ACCESS_SECRET: SECRET, ...KEYS });
    expect(config.port).toBe(4000);
    expect(config.env).toBe("development");
    expect(config.webOrigins).toEqual(["http://localhost:3000"]);
    expect(config.cookieSecure).toBe(false);
    expect(config.mongoUrl).toBe("mongodb://127.0.0.1:27018/docmind");
  });

  it("fails with a readable message when the JWT secret is missing", () => {
    expect(() => buildConfig({ ...KEYS })).toThrow(/JWT_ACCESS_SECRET/);
  });

  it("requires storage credentials and applies upload defaults", () => {
    expect(() => buildConfig({ JWT_ACCESS_SECRET: SECRET })).toThrow(/S3_ACCESS_KEY/);
    const config = buildConfig({ JWT_ACCESS_SECRET: SECRET, ...KEYS });
    expect(config.uploads).toEqual({ maxBytes: 10 * 1024 * 1024, maxDocsPerUser: 20 });
    expect(config.s3.endpoint).toBe("http://127.0.0.1:9000");
  });

  it("rejects a short JWT secret without echoing it", () => {
    expect(() => buildConfig({ JWT_ACCESS_SECRET: "short", ...KEYS })).toThrow(/at least 32/);
    try {
      buildConfig({ JWT_ACCESS_SECRET: "short", ...KEYS });
    } catch (err) {
      expect(String(err)).not.toContain("short\n");
    }
  });

  it("builds credentialed Mongo and Redis URLs and encodes special characters", () => {
    const config = buildConfig({
      JWT_ACCESS_SECRET: SECRET,
      ...KEYS,
      MONGO_ROOT_USER: "docmind",
      MONGO_ROOT_PASSWORD: "p@ss:word/1",
      REDIS_PASSWORD: "r#dis pass",
    });
    expect(config.mongoUrl).toBe(
      "mongodb://docmind:p%40ss%3Aword%2F1@127.0.0.1:27018/docmind?authSource=admin",
    );
    expect(config.redisUrl).toBe("redis://:r%23dis%20pass@127.0.0.1:6379");
  });

  it("uses secure cookies in production and allows several origins", () => {
    const config = buildConfig({
      JWT_ACCESS_SECRET: SECRET,
      ...KEYS,
      NODE_ENV: "production",
      WEB_ORIGIN: "https://a.example.com, https://b.example.com",
    });
    expect(config.cookieSecure).toBe(true);
    expect(config.webOrigins).toEqual(["https://a.example.com", "https://b.example.com"]);
  });

  it("requires a Gemini key, and treats a blank one as missing", () => {
    const env = { JWT_ACCESS_SECRET: SECRET, ...KEYS };
    expect(() => buildConfig({ ...env, GEMINI_API_KEY: undefined })).toThrow(
      /GEMINI_API_KEY: is required/,
    );
    expect(() => buildConfig({ ...env, GEMINI_API_KEY: " " })).toThrow(
      /GEMINI_API_KEY: is required/,
    );
  });

  it("limits chat to 15 questions a minute unless told otherwise", () => {
    const env = { JWT_ACCESS_SECRET: SECRET, ...KEYS };
    expect(buildConfig(env).rateLimit.chatPerUser).toEqual({
      points: 15,
      durationSeconds: 60,
      blockSeconds: 0,
    });
    expect(buildConfig({ ...env, CHAT_RATE_PER_MINUTE: "3" }).rateLimit.chatPerUser.points).toBe(3);
  });

  it.each([
    ["current", { GEMINI_EMBEDDING_MODEL: "model-x", GEMINI_EMBEDDING_DIMS: "256" }, 0],
    ["deprecated", { EMBEDDING_MODEL: "model-x", EMBEDDING_DIMENSIONS: "256" }, 2],
  ])("gives the API and the standalone worker the same settings from %s names", (_l, names, n) => {
    const env = {
      JWT_ACCESS_SECRET: SECRET,
      ...KEYS,
      ...names,
      QDRANT_API_KEY: "qdrant-key",
      QUEUE_PREFIX: "custom",
    };
    const config = buildConfig(env);
    expect(config.gemini).toMatchObject({ embeddingModel: "model-x", embeddingDimensions: 256 });
    expect(config.envWarnings).toHaveLength(n);
    expect(toWorkerConfig(config)).toEqual(buildWorkerConfig(env));
  });
});
