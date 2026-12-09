import { describe, expect, it } from "vitest";
import { loginSchema, registerSchema } from "@docmind/shared";

describe("registerSchema", () => {
  it("normalizes the email", () => {
    const parsed = registerSchema.parse({
      email: "  Alice@Example.COM ",
      password: "long enough pw",
    });
    expect(parsed.email).toBe("alice@example.com");
  });

  it("rejects short passwords and bad emails", () => {
    expect(registerSchema.safeParse({ email: "a@example.com", password: "short" }).success).toBe(
      false,
    );
    expect(
      registerSchema.safeParse({ email: "not-an-email", password: "long enough pw" }).success,
    ).toBe(false);
  });

  it("rejects overly long passwords", () => {
    const result = registerSchema.safeParse({ email: "a@example.com", password: "x".repeat(129) });
    expect(result.success).toBe(false);
  });
});

describe("loginSchema", () => {
  it("requires a password but does not enforce length rules on login", () => {
    expect(loginSchema.safeParse({ email: "a@example.com", password: "" }).success).toBe(false);
    expect(loginSchema.safeParse({ email: "a@example.com", password: "x" }).success).toBe(true);
  });
});
