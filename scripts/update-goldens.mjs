// Records the regression records in tests/regression again. Run this, and
// commit what it changes, only when a change in behaviour or look is intended:
// the records exist so that an unintended one cannot slip through.
import { spawnSync } from "node:child_process";

const env = { ...process.env, UPDATE_GOLDEN: "1" };
const steps = [
  ["npx", ["vitest", "run", "tests/regression"]],
  ["npm", ["run", "build"]],
  ["node", ["tests/e2e/look.mjs"]],
];
for (const [command, args] of steps) {
  const run = spawnSync(command, args, { env, stdio: "inherit", shell: process.platform === "win32" });
  if (run.status !== 0) process.exit(run.status ?? 1);
}
