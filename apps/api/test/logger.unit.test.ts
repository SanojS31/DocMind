import { describe, expect, it } from "vitest";
import { createLogger } from "../src/lib/logger.js";

describe("logger redaction", () => {
  it("never writes cookies, auth headers, csrf tokens or set-cookie values", () => {
    const lines: string[] = [];
    const logger = createLogger(
      { env: "test", logLevel: "info" },
      { write: (line: string) => void lines.push(line) },
    );

    logger.info(
      {
        req: {
          headers: {
            cookie: "dm_rt=SECRET_REFRESH; dm_at=SECRET_ACCESS",
            authorization: "Bearer SECRET_BEARER",
            "x-csrf-token": "SECRET_CSRF",
            "user-agent": "vitest",
          },
        },
        res: { headers: { "set-cookie": ["dm_rt=SECRET_SET_COOKIE; HttpOnly"] } },
      },
      "request completed",
    );

    const output = lines.join("");
    for (const secret of [
      "SECRET_REFRESH",
      "SECRET_ACCESS",
      "SECRET_BEARER",
      "SECRET_CSRF",
      "SECRET_SET_COOKIE",
    ]) {
      expect(output).not.toContain(secret);
    }
    expect(output).toContain("vitest"); // non-sensitive fields are still logged
  });
});
