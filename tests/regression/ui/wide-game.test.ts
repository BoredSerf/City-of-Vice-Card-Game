// @vitest-environment happy-dom
import { START_GAME, recordWalks } from "./walk.ts";

recordWalks(
  import.meta.filename,
  [{ name: "wide, full game", layout: "desktop", seed: 22, steps: 220, first: START_GAME }],
  ["choose-opening", "inspect", "end"],
);
