import type { NextConfig } from "next";

// Public pages and read APIs are the same for everyone, so Vercel's edge may serve them for 10 s and refresh in
// the background (a page is at most ~10 s behind the chain). Wallet-specific routes (/api/plan, /api/holdings,
// uploads, cron) are never cached.
const EDGE = [{ key: "Vercel-CDN-Cache-Control", value: "max-age=10, stale-while-revalidate=50" }];
const PUBLIC = ["/", "/market", "/drops", "/drops/:path*", "/c/:path*", "/shop/:path*", "/agents", "/judges", "/sell", "/create", "/campaign", "/stats", "/skill.md", "/llms.txt", "/api/listings", "/api/drops", "/api/collections", "/api/offers", "/api/campaign"];

const nextConfig: NextConfig = {
  async headers() {
    return PUBLIC.map((source) => ({ source, headers: EDGE }));
  },
  // Every page shows live chain state and must return real 404s, so pages render per request
  // (export const dynamic = "force-dynamic") instead of using Cache Components.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
