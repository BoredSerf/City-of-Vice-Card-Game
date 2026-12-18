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
const shell = process.platform === "win32";
for (const [command, args] of steps) {
  const run = spawnSync(command, args, { env, stdio: "inherit", shell });
  if (run.status !== 0) process.exit(run.status ?? 1);
}

// The look record must not depend on the machine's fonts, or it would pass here and fail elsewhere.
// Replay it with a much wider typeface standing in for Arial; every screen must still match.
const wider = { ...process.env, LOOK_FONT: "Verdana, DejaVu Sans, Georgia, Times New Roman" };
const replay = spawnSync("node", ["tests/e2e/look.mjs"], { env: wider, stdio: "inherit", shell });
if (replay.status !== 0) {
  console.error(
    "The screens listed above depend on text size. That is a gap in tests/e2e/look.mjs, not in the game.",
  );
  process.exit(replay.status ?? 1);
}
