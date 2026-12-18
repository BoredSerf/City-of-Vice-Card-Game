// @vitest-environment happy-dom
import { START_GAME, recordWalks } from "./walk.ts";

recordWalks(
  import.meta.filename,
  [{ name: "phone, full game", layout: "mobile", seed: 21, steps: 220, first: START_GAME }],
  ["choose-opening", "inspect", "phone-view", "end"],
);
