// @vitest-environment happy-dom
import { START_PRACTICE, recordWalks } from "./walk.ts";

recordWalks(
  import.meta.filename,
  [{ name: "phone, practice match", layout: "mobile", seed: 24, steps: 160, first: START_PRACTICE }],
  ["tutorial", "inspect"],
);
