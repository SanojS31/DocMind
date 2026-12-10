import { describe, expect, it } from "vitest";
import { buildConfig } from "../src/config.js";

const SECRET = "a-long-enough-secret-for-the-config-test";
const S3 = { S3_ACCESS_KEY: "local-access", S3_SECRET_KEY: "local-secret-key" };

describe("buildConfig", () => {
  it("applies defaults", () => {
    const config = buildConfig({ JWT_ACCESS_SECRET: SECRET, ...S3 });
    expect(config.port).toBe(4000);
    expect(config.env).toBe("development");
    expect(config.webOrigins).toEqual(["http://localhost:3000"]);
    expect(config.cookieSecure).toBe(false);
    expect(config.mongoUrl).toBe("mongodb://127.0.0.1:27018/docmind");
  });

  it("fails with a readable message when the JWT secret is missing", () => {
    expect(() => buildConfig({ ...S3 })).toThrow(/JWT_ACCESS_SECRET/);
  });

  it("requires storage credentials and applies upload defaults", () => {
    expect(() => buildConfig({ JWT_ACCESS_SECRET: SECRET })).toThrow(/S3_ACCESS_KEY/);
    const config = buildConfig({ JWT_ACCESS_SECRET: SECRET, ...S3 });
    expect(config.uploads).toEqual({ maxBytes: 10 * 1024 * 1024, maxDocsPerUser: 20 });
    expect(config.s3.endpoint).toBe("http://127.0.0.1:9000");
  });

  it("rejects a short JWT secret without echoing it", () => {
    expect(() => buildConfig({ JWT_ACCESS_SECRET: "short", ...S3 })).toThrow(/at least 32/);
    try {
      buildConfig({ JWT_ACCESS_SECRET: "short", ...S3 });
    } catch (err) {
      expect(String(err)).not.toContain("short\n");
    }
  });

  it("builds credentialed Mongo and Redis URLs and encodes special characters", () => {
    const config = buildConfig({
      JWT_ACCESS_SECRET: SECRET,
      ...S3,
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
      ...S3,
      NODE_ENV: "production",
      WEB_ORIGIN: "https://a.example.com, https://b.example.com",
    });
    expect(config.cookieSecure).toBe(true);
    expect(config.webOrigins).toEqual(["https://a.example.com", "https://b.example.com"]);
  });
});
