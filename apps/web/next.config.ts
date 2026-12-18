import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";
import type { NextConfig } from "next";

// Next only reads .env files in apps/web. Pick the one setting it needs from the root .env, so the
// API's secrets never enter this process.
const rootEnv = path.resolve(process.cwd(), "../../.env");
const apiOrigin = (
  process.env.API_ORIGIN ||
  (existsSync(rootEnv) && parseEnv(readFileSync(rootEnv, "utf8")).API_ORIGIN) ||
  "http://localhost:4000"
).replace(/\/+$/, "");

const nextConfig: NextConfig = {
  // Hides the Next.js "N" dev badge (dev only; never shown in production).
  devIndicators: false,
  // Lets a verification build go to its own folder instead of the dev server's .next.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination: `${apiOrigin}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
