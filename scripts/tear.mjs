import { spawnSync } from "node:child_process";
import path from "node:path";
import { workspace } from "./packages.mjs";

// `PRISM_RUNS=5000 pnpm test:tear` plays more stories, and another PRISM_SEED other ones. Tear needs Bun.
const { PRISM_RUNS = "150", PRISM_SEED = "1" } = process.env;

// Tear finds the models by itself, and fails without one. They import `src/...`, which Bun resolves through the tsconfig of the package it runs in.
const { status } = spawnSync(
  path.join(workspace, "node_modules/.bin/tear"),
  ["test", "--runs", PRISM_RUNS, "--seed", PRISM_SEED],
  { cwd: path.join(workspace, "packages/core"), stdio: "inherit" },
);

if (status !== 0) {
  console.error(
    `Again: PRISM_SEED=${PRISM_SEED} PRISM_RUNS=${PRISM_RUNS} pnpm test:tear`,
  );
}

process.exit(status ?? 1);
