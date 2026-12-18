// @vitest-environment happy-dom
import { START_GAME, recordWalks } from "./walk.ts";

recordWalks(
  import.meta.filename,
  [
    { name: "automatic layout, full game", layout: "auto", seed: 23, steps: 70, first: START_GAME },
    {
      name: "switching layout mid-game",
      layout: "auto",
      seed: 26,
      steps: 110,
      first: START_GAME,
      switchLayout: true,
    },
  ],
  ["choose-opening", "select#v-layout"],
);
