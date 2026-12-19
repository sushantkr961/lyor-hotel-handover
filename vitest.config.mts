import { defineConfig } from "vitest/config";
import path from "node:path";
import { config } from "dotenv";

// Picks up TEST_DATABASE_URL from .env.local for the integration tests.
config({ path: ".env.local", quiet: true });

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      // server-only throws outside React Server Components; tests run in plain Node.
      "server-only": path.resolve(import.meta.dirname, "test/server-only-stub.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "test/**/*.test.ts"],
    exclude: ["e2e/**", "node_modules/**"],
    fileParallelism: false, // integration tests share one test database
    testTimeout: 20_000,
  },
});
