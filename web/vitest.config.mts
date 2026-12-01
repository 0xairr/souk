import path from "node:path";
import { defineConfig } from "vitest/config";

// Two projects: fast unit tests, and fork tests that run against an anvil fork of BSC with Souk deployed
// (test/fork.ts starts it once for the whole run). Fork test files end in `.fork.test.ts`.
export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "."),
      "server-only": path.resolve(import.meta.dirname, "test/server-only-stub.ts"),
    },
  },
  test: {
    projects: [
      {
        extends: true,
        test: { name: "unit", include: ["test/**/*.test.ts"], exclude: ["test/**/*.fork.test.ts"] },
      },
      {
        extends: true,
        test: {
          name: "fork",
          include: ["test/**/*.fork.test.ts"],
          globalSetup: ["test/fork.ts"],
          testTimeout: 120_000,
          hookTimeout: 180_000,
          fileParallelism: false,
        },
      },
    ],
  },
});
