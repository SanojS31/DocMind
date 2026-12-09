import { describe, expect, it } from "vitest";
import { buildConfig } from "../src/config.js";

const SECRET = "a-long-enough-secret-for-the-config-test";

describe("buildConfig", () => {
  it("applies defaults", () => {
    const config = buildConfig({ JWT_ACCESS_SECRET: SECRET });
    expect(config.port).toBe(4000);
    expect(config.env).toBe("development");
    expect(config.webOrigins).toEqual(["http://localhost:3000"]);
    expect(config.cookieSecure).toBe(false);
    expect(config.mongoUrl).toBe("mongodb://127.0.0.1:27018/docmind");
  });

  it("fails with a readable message when the JWT secret is missing", () => {
    expect(() => buildConfig({})).toThrow(/JWT_ACCESS_SECRET/);
  });

  it("rejects a short JWT secret without echoing it", () => {
    expect(() => buildConfig({ JWT_ACCESS_SECRET: "short" })).toThrow(/at least 32/);
    try {
      buildConfig({ JWT_ACCESS_SECRET: "short" });
    } catch (err) {
      expect(String(err)).not.toContain("short\n");
    }
  });

  it("builds credentialed Mongo and Redis URLs and encodes special characters", () => {
    const config = buildConfig({
      JWT_ACCESS_SECRET: SECRET,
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
      NODE_ENV: "production",
      WEB_ORIGIN: "https://a.example.com, https://b.example.com",
    });
    expect(config.cookieSecure).toBe(true);
    expect(config.webOrigins).toEqual(["https://a.example.com", "https://b.example.com"]);
  });
});
