import { defineConfig } from "vitest/config";

// Apart from the others, because `pnpm test:servers` has to start the servers first.
export default defineConfig({
  test: {
    name: "servers",
    include: ["tests/servers/**/*.test.ts"],
    // The files share one flagd, and one test changes its flags.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
