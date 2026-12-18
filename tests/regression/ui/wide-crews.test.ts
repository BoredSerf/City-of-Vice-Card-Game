// @vitest-environment happy-dom
import { newSession, saveSession } from "../../../src/app/storage.ts";
import { CREW_NAMES } from "../../../src/engine/index.ts";
import { crewPosition } from "../positions.ts";
import { RESUME, recordWalks } from "./walk.ts";
import type { Walk } from "./walk.ts";

/** A saved game in which you already hold each crew in turn, so every crew bonus is on screen. */
const walks = CREW_NAMES.map((crew, i): Walk => {
  const seed = 340 + i;
  const rival = CREW_NAMES[(i + 5) % CREW_NAMES.length] as string;
  return {
    name: `wide, holding ${crew} against ${rival}`,
    layout: "desktop",
    seed,
    steps: 25,
    first: RESUME,
    prepare: () => saveSession(localStorage, newSession(crewPosition(seed, crew, rival))),
  };
});

recordWalks(import.meta.filename, walks, ["resume", "inspect", "crew"]);
