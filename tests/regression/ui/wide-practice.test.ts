// @vitest-environment happy-dom
import { START_PRACTICE, recordWalks } from "./walk.ts";

recordWalks(
  import.meta.filename,
  [{ name: "wide, practice match", layout: "desktop", seed: 25, steps: 160, first: START_PRACTICE }],
  ["tutorial", "inspect"],
);
