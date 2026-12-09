import { describe, expect, it } from "vitest";
import { hashPassword, verifyAgainstDummy, verifyPassword } from "../src/modules/auth/password.js";

describe("password hashing", () => {
  it("produces an Argon2id hash", async () => {
    const hash = await hashPassword("correct horse battery");
    expect(hash).toMatch(/^\$argon2id\$/);
  });

  it("verifies the right password and rejects the wrong one", async () => {
    const hash = await hashPassword("correct horse battery");
    expect(await verifyPassword(hash, "correct horse battery")).toBe(true);
    expect(await verifyPassword(hash, "wrong horse battery")).toBe(false);
  });

  it("uses a different salt every time", async () => {
    const [a, b] = await Promise.all([
      hashPassword("same password 1"),
      hashPassword("same password 1"),
    ]);
    expect(a).not.toBe(b);
  });

  it("returns false (not an exception) for a malformed stored hash", async () => {
    expect(await verifyPassword("not-a-hash", "whatever password")).toBe(false);
  });

  it("dummy verification completes without throwing", async () => {
    await expect(verifyAgainstDummy("anything at all")).resolves.toBeUndefined();
  });
});
