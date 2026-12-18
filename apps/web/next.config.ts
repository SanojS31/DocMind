import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Lets a verification build go to its own folder instead of the dev server's .next.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination: "http://localhost:4000/api/v1/:path*",
      },
    ];
  },
};

export default nextConfig;
