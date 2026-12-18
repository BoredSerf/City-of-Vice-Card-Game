// @vitest-environment happy-dom
import { newSession, saveSession } from "../../../src/app/storage.ts";
import { MOMENTS, momentState } from "../moments.ts";
import { RESUME, recordWalks } from "./walk.ts";
import type { Walk } from "./walk.ts";

/** Each walk resumes a saved game at one moment, uses the controls that moment is about, then wanders. */
const walks = MOMENTS.map((moment, i): Walk => {
  const state = momentState(moment);
  return {
    name: "wide, " + moment.name,
    layout: "desktop",
    seed: 600 + i,
    steps: 20,
    first: [...RESUME, ...(moment.then?.(state) ?? [])],
    prepare: () => saveSession(localStorage, newSession(state)),
  };
});

recordWalks(import.meta.filename, walks, [
  "draw-discard",
  "legit-cash-confirm",
  "trim",
  "discard",
  "discard-confirm",
  "operator",
  "target",
  "operator-confirm",
  "swap",
  "swap-own",
  "swap-confirm",
  "docks-toggle",
  "select",
  "cash-confirm",
]);
