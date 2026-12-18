// @vitest-environment happy-dom
import { newSession, saveSession } from "../../../src/app/storage.ts";
import { CREW_NAMES } from "../../../src/engine/index.ts";
import { crewPosition } from "../positions.ts";
import { RESUME, recordWalks } from "./walk.ts";
import type { Walk } from "./walk.ts";

/** A saved game in which you already hold each crew in turn, so every crew bonus is on screen. */
const walks = CREW_NAMES.map((crew, i): Walk => {
  const seed = 300 + i;
  const rival = CREW_NAMES[(i + 3) % CREW_NAMES.length] as string;
  return {
    name: `phone, holding ${crew} against ${rival}`,
    layout: "mobile",
    seed,
    steps: 25,
    first: RESUME,
    prepare: () => saveSession(localStorage, newSession(crewPosition(seed, crew, rival))),
  };
});

recordWalks(import.meta.filename, walks, ["resume", "inspect", "crew"]);
