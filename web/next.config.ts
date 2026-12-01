import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
