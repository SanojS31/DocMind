import { describe, expect, it } from "vitest";
import { resolveDeprecatedEnv } from "../src/env.js";

describe("resolveDeprecatedEnv", () => {
  it("fills in the current names from the deprecated ones and warns about each", () => {
    const { env, warnings } = resolveDeprecatedEnv({
      EMBEDDING_MODEL: "old-model",
      EMBEDDING_DIMENSIONS: "256",
    });
    expect(env.GEMINI_EMBEDDING_MODEL).toBe("old-model");
    expect(env.GEMINI_EMBEDDING_DIMS).toBe("256");
    expect(warnings).toEqual([
      "EMBEDDING_MODEL is deprecated, use GEMINI_EMBEDDING_MODEL instead",
      "EMBEDDING_DIMENSIONS is deprecated, use GEMINI_EMBEDDING_DIMS instead",
    ]);
  });

  it("lets the current name win when both are set", () => {
    const { env, warnings } = resolveDeprecatedEnv({
      EMBEDDING_MODEL: "old-model",
      GEMINI_EMBEDDING_MODEL: "new-model",
    });
    expect(env.GEMINI_EMBEDDING_MODEL).toBe("new-model");
    expect(warnings).toEqual([
      "EMBEDDING_MODEL is deprecated and ignored, because GEMINI_EMBEDDING_MODEL is set",
    ]);
  });

  it("stays quiet for current names and does not change its input", () => {
    const source = { GEMINI_EMBEDDING_MODEL: "new-model", EMBEDDING_DIMENSIONS: "" };
    const { env, warnings } = resolveDeprecatedEnv(source);
    expect(env).toEqual(source);
    expect(env).not.toBe(source);
    expect(warnings).toEqual([]);
  });
});
