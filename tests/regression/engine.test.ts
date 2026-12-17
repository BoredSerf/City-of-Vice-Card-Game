/**
 * Regression record of the rules engine as it behaves today.
 *
 * Seeded games are played with a seeded stand-in for the human (mostly sensible
 * moves, some deliberately wrong) against the real rival. Every command, every
 * refusal and the full state after every step go into one digest per game. The
 * prototype parity test no longer covers the revised rules; this does, because
 * it records the TypeScript engine against itself.
 *
 * Three sets: ordinary deals, practice matches, and positions where both sides
 * start with a complete crew so each crew bonus is used heavily.
 */
import { describe, expect, it } from "vitest";
import {
  CREW_NAMES,
  apply,
  createRng,
  hasCrewBonus,
  newTutorial,
  rivalStep,
} from "../../src/engine/index.ts";
import type { Command, GameState } from "../../src/engine/index.ts";
import { HOW_TO_UPDATE, UPDATING, canonical, digest, dump, readGolden, writeGolden } from "./golden.ts";
import { deal, humanCommand } from "./play.ts";
import { crewPositions } from "./positions.ts";

const GOLDEN = new URL("./engine.golden.json", import.meta.url).pathname;
const FULL_GAMES = 240;
const TUTORIAL_GAMES = 60;
const CREW_GAMES_PER_CREW = 14;
const MAX_STEPS = 900;

interface GameRecord {
  seed: number;
  steps: number;
  accepted: number;
  refused: number;
  winner: number | null;
  reason: string | null;
  digest: string;
}

interface Coverage {
  accepted: Record<string, number>;
  refused: Record<string, number>;
  rivalAccepted: Record<string, number>;
  /** Games in which either side held the crew bonus at some point. */
  crewBonusGames: Record<string, number>;
  doubleCash: number;
}

type Kind = "full" | "tutorial" | "crews";

function play(kind: Kind, seed: number, start: GameState, coverage: Coverage): GameRecord {
  const q = createRng(seed * 7919 + 13).next;
  let state = start;

  const lines: string[] = [canonical(state)];
  const crews = new Set<string>();
  const record: GameRecord = {
    seed,
    steps: 0,
    accepted: 0,
    refused: 0,
    winner: null,
    reason: null,
    digest: "",
  };
  const count = (bucket: Record<string, number>, key: string) => (bucket[key] = (bucket[key] ?? 0) + 1);
  let rivalSteps = 0;

  while (state.winner === null && record.steps < MAX_STEPS) {
    record.steps++;
    if (state.current === 1) {
      const step = rivalStep(state, rivalSteps++);
      lines.push(canonical(["rival", step.command ?? null, step.fx ?? null, step.done, step.state]));
      if (step.command) {
        count(coverage.rivalAccepted, step.command.type);
        if ("extraColor" in step.command && step.command.extraColor !== undefined) coverage.doubleCash++;
      }
      state = step.state;
      if (step.done) rivalSteps = 0;
    } else {
      const command = humanCommand(state, q);
      const result = apply(state, 0, command);
      if (result.ok) {
        record.accepted++;
        count(coverage.accepted, command.type);
        if ("extraColor" in command && command.extraColor !== undefined) coverage.doubleCash++;
        lines.push(canonical(["you", command, result.fx ?? null, result.state]));
        state = result.state;
      } else {
        record.refused++;
        count(coverage.refused, command.type);
        lines.push(canonical(["you", command, result.error]));
      }
    }
    for (const p of state.players) for (const crew of CREW_NAMES) if (hasCrewBonus(p, crew)) crews.add(crew);
  }
  for (const crew of crews) count(coverage.crewBonusGames, crew);

  record.winner = state.winner;
  record.reason = state.winReason ?? null;
  record.digest = digest(lines.join("\n"));
  dump(`engine/${kind}-${seed}.jsonl`, lines.join("\n") + "\n");
  return record;
}

function record() {
  const coverage: Coverage = {
    accepted: {},
    refused: {},
    rivalAccepted: {},
    crewBonusGames: {},
    doubleCash: 0,
  };
  const seeds = (count: number, first: number) => Array.from({ length: count }, (_, i) => first + i);
  const full = seeds(FULL_GAMES, 1000).map((seed) => play("full", seed, deal(seed), coverage));
  const tutorial = seeds(TUTORIAL_GAMES, 5000).map((seed) =>
    play("tutorial", seed, newTutorial(seed), coverage),
  );
  const crews = crewPositions(CREW_GAMES_PER_CREW, 9000).map(({ seed, state }) =>
    play("crews", seed, state, coverage),
  );
  const sorted = (bucket: Record<string, number>) => Object.fromEntries(Object.entries(bucket).sort());
  return {
    about: "Regression record of the rules engine. Regenerate with `npm run golden:update`.",
    coverage: {
      accepted: sorted(coverage.accepted),
      refused: sorted(coverage.refused),
      rivalAccepted: sorted(coverage.rivalAccepted),
      crewBonusGames: sorted(coverage.crewBonusGames),
      doubleCash: coverage.doubleCash,
    },
    full,
    tutorial,
    crews,
  };
}

describe("engine regression record", () => {
  const actual = record();

  it("exercises every command and every crew bonus", () => {
    const commands: Command["type"][] = [
      "collect_income",
      "draw",
      "discard_draw_choice",
      "discard_hand",
      "cash_pending_legit",
      "activate",
      "cash",
      "trade",
      "trade_distributors",
      "use_operator",
      "trim",
      "end_turn",
    ];
    // Each command is accepted and refused often enough that both paths are recorded.
    for (const type of commands)
      expect(actual.coverage.accepted[type] ?? 0, type + " accepted").toBeGreaterThan(10);
    for (const type of commands.filter((t) => t !== "collect_income" && t !== "end_turn"))
      expect(actual.coverage.refused[type] ?? 0, type + " refused").toBeGreaterThan(0);
    for (const crew of CREW_NAMES)
      expect(actual.coverage.crewBonusGames[crew] ?? 0, crew + " held").toBeGreaterThan(20);
    expect(actual.coverage.doubleCash, "Club Circuit double cash").toBeGreaterThan(5);
    expect(actual.coverage.rivalAccepted.trade_distributors ?? 0, "rival Rust Belt swap").toBeGreaterThan(0);
    expect(actual.full.filter((g) => g.winner !== null).length).toBeGreaterThan(FULL_GAMES * 0.8);
    expect(actual.tutorial.filter((g) => g.winner !== null).length).toBeGreaterThan(TUTORIAL_GAMES * 0.8);
  });

  it("plays every seeded game exactly as recorded", () => {
    if (UPDATING) return writeGolden(GOLDEN, actual);
    const golden = readGolden<typeof actual>(GOLDEN);
    if (!golden)
      throw new Error("tests/regression/engine.golden.json is missing. Run `npm run golden:update`.");
    for (const kind of ["full", "tutorial", "crews"] as const) {
      const changed = actual[kind].filter((game, i) => canonical(game) !== canonical(golden[kind]?.[i]));
      expect(
        changed.map((game) => game.seed),
        `${kind} games that no longer play as recorded (seeds). ${HOW_TO_UPDATE}`,
      ).toEqual([]);
      expect(actual[kind].length).toBe(golden[kind]?.length);
    }
    expect(actual.coverage, HOW_TO_UPDATE).toEqual(golden.coverage);
  });
});
