// The adapters against real flag servers. It needs Docker, which is why it stays out of `pnpm check`.
import { spawnSync } from "node:child_process";
import { cpSync } from "node:fs";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const COMPOSE = ["compose", "-f", "tests/servers/compose.yaml"];

const run = (command, args) =>
  spawnSync(command, args, { cwd: root, stdio: "inherit" }).status ?? 1;

// Ctrl+C reaches the child too; this process stays to remove the containers.
process.on("SIGINT", () => {});
cpSync(`${root}tests/servers/flagd`, `${root}.artifacts/flagd`, {
  recursive: true,
});

// Its image has no shell for a health check of Docker's.
const waitForFlagd = async (attempts = 100) => {
  try {
    const response = await fetch("http://127.0.0.1:8014/readyz");

    if (response.ok) {
      return;
    }
  } catch {
    // Not listening yet.
  }

  if (attempts === 0) {
    throw new Error("flagd did not become ready.");
  }

  await setTimeout(100);

  return waitForFlagd(attempts - 1);
};

let status = 1;

try {
  if (run("docker", [...COMPOSE, "up", "-d", "--wait"]) === 0) {
    await waitForFlagd();
    status = run("pnpm", [
      "exec",
      "vitest",
      "run",
      "--config",
      "tests/servers/vitest.config.ts",
      ...process.argv.slice(2),
    ]);
  }
} finally {
  run("docker", [...COMPOSE, "down", "-v"]);
}

process.exit(status);
