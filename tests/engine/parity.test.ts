/**
 * Parity with the prototype. The prototype's rules engine is loaded straight
 * from index.html and driven side by side with the TypeScript engine: after
 * every action both must report the same result and hold the same state.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CARDS,
  COLORS,
  CREW_BONUSES,
  CREW_NAMES,
  RUST_BELT,
  currentCrewText,
  apply,
  autoPayment,
  capacity,
  card,
  chooseCommand,
  createRng,
  crewMembers,
  hasCrewBonus,
  illegalCount,
  legalTurn,
  newGame,
  resolveCost,
  resourceLimit,
  total,
  viewFor,
} from "../../src/engine/index.ts";
import type { Color, Command, GameState, Side } from "../../src/engine/index.ts";
import type { Rng } from "../../src/engine/rng.ts";
import * as rules from "../../src/engine/rules.ts";
import { comparable, execMine, execProto, frozenCopy, loadPrototype, pick, randomColor } from "./helpers.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */

const P = loadPrototype();
const GAMES = Number(process.env.PARITY_GAMES ?? 400);

describe("card catalog", () => {
  it("matches the prototype's 36 cards", () => {
    expect(JSON.parse(JSON.stringify(CARDS))).toEqual(
      P.CARDS.map((c: any) => {
        const { flavor: _flavor, abilityCost: _abilityCost, ...rest } = c;
        return { ...rest, crew: currentCrewText(rest.crew) };
      }),
    );
    expect([...COLORS]).toEqual(P.COLORS);
  });

  it("matches the prototype's crews and the recorded inventory", () => {
    expect(CREW_NAMES.map((crew) => [crew, crewMembers(crew).map((c) => c.name)])).toEqual(
      P.CREWS.map(([crew, rows]: [string, [string][]]) => [
        currentCrewText(crew),
        rows.map(([name]) => name),
      ]),
    );
    expect(Object.keys(CREW_BONUSES)).toEqual([...CREW_NAMES]);
    const inventory = JSON.parse(
      readFileSync(new URL("../characterization/cards.json", import.meta.url), "utf8"),
    );
    const recorded: any[] = Array.isArray(inventory) ? inventory : inventory.cards;
    expect(recorded.map((c) => c.name)).toEqual(CARDS.map((c) => c.name));
  });
});

/** A human-side move for fuzzing: mostly sensible, sometimes deliberately wrong. */
function pickHumanCommand(s: GameState, q: Rng): Command {
  const p = s.players[0];
  const anyId = () => Math.floor(q() * 36);
  if (s.phase === "ready") return { type: "collect_income" };
  if (s.phase === "trim")
    return {
      type: "trim",
      color: pick(
        COLORS.filter((c) => p.res[c] > 0),
        q,
      ),
    };
  if (s.phase === "draw_discard") {
    const ids = s.pendingDrawDiscard?.ids ?? [];
    return { type: "discard_draw_choice", id: q() < 0.9 && ids.length ? pick(ids, q) : anyId() };
  }
  if (s.phase === "legit_cash") {
    const legits = p.hand.filter((id) => card(id).type === "legit");
    return {
      type: "cash_pending_legit",
      id: q() < 0.9 && legits.length ? pick(legits, q) : anyId(),
      color: randomColor(q),
    };
  }
  const r = q();
  if (r < 0.5) return chooseCommand(viewFor(s, 0)) ?? { type: "end_turn" };
  if (r < 0.58) return { type: "end_turn" };
  const rival = s.players[1];
  const fromHand = () => (p.hand.length && q() < 0.9 ? pick(p.hand, q) : anyId());
  const colors = (n: number): Color[] => Array.from({ length: n }, () => randomColor(q));
  switch (Math.floor(q() * 7)) {
    case 0: {
      const id = fromHand();
      const wild = card(id).cost.filter((c) => c === "Any").length;
      return q() < 0.6 ? { type: "activate", id } : { type: "activate", id, picks: colors(wild) };
    }
    case 1: {
      const id = fromHand();
      return { type: "cash", id, color: q() < 0.8 ? card(id).color : randomColor(q) };
    }
    case 2: {
      const payment = q() < 0.75 ? autoPayment(p, p.drawPrice) : colors(Math.floor(q() * 4));
      return { type: "draw", payment, useDocksBonus: q() < 0.5 };
    }
    case 3:
      return { type: "trade", from: randomColor(q), to: randomColor(q) };
    case 4: {
      const own = p.active.length && q() < 0.9 ? pick(p.active, q) : anyId();
      const theirs = rival.active.length && q() < 0.9 ? pick(rival.active, q) : anyId();
      return { type: "trade_distributors", ownId: own, rivalId: theirs };
    }
    default: {
      const operators = p.active.filter((id) => card(id).type === "operator");
      const opId = operators.length && q() < 0.95 ? pick(operators, q) : anyId();
      const target = () => (rival.active.length && q() < 0.95 ? pick(rival.active, q) : anyId());
      return { type: "use_operator", opId, targetIds: q() < 0.7 ? [target()] : [target(), target()] };
    }
  }
}

/** True when the public API deliberately refuses what the prototype's helper would accept. */
function publicGate(s: GameState, cmd: Command): boolean {
  const p = s.players[0];
  if (!legalTurn(s, 0)) return false;
  if (cmd.type === "draw") return p.hand.length >= 7;
  if (cmd.type === "use_operator")
    return (
      CARDS[cmd.opId]?.ability === "buy" &&
      p.active.includes(cmd.opId) &&
      illegalCount(p) >= capacity(p) &&
      p.hand.length >= 7
    );
  return false;
}

// Compare against the archived prototype only until one of the revised bonuses activates.
const revisedCrews = [
  "The Burbs",
  RUST_BELT,
  "Arts District",
  "Club Circuit",
  "Night Shift",
  "Trailer Park",
  "Hill Country",
];
const revisedCrewPresent = (s: GameState): boolean =>
  s.players.some((p) => revisedCrews.some((crew) => hasCrewBonus(p, crew)));

function compareBoard(s: unknown): any {
  const board = comparable(s);
  for (const log of board.logs) {
    log.msg = currentCrewText(log.msg)
      .replace(" buys ", " steals ")
      .replace("avoids the buyout", "avoids being stolen");
    const crew = [...revisedCrews, "The Docks"].find((name) => log.msg.startsWith(name + " complete!"));
    if (crew) log.msg = crew + " complete!";
  }
  return board;
}
const normalizeSwapError = (error: string | null): string | null =>
  error === "Complete " + RUST_BELT + " to trade distributors."
    ? "Complete Arts District to trade distributors."
    : error;

interface Tally {
  actions: number;
  rejected: number;
  rivalActions: number;
  finished: number;
  fx: number;
  gated: number;
  deadEnds: number;
  reshuffles: number;
  revisedStarts: number;
}

function prototypeFX(fx: unknown): unknown {
  if (!fx || typeof fx !== "object") return fx;
  const { killedIds: _visualAnnotation, ...original } = fx as Record<string, unknown>;
  return original;
}

function playOneGame(seed: number, tally: Tally): void {
  const q = createRng(seed ^ 0x9e3779b9).next;
  const opening = pick(
    CARDS.filter((c) => c.type === "illegal"),
    q,
  ).id;

  const protoRng = createRng(seed);
  const proto = P.newState(protoRng.next, opening);
  const dealt = newGame(seed, opening);
  if (!dealt.ok) throw new Error(dealt.error);
  let mine = dealt.state;

  const check = (label: string, fxMine?: unknown) => {
    const fxProto = proto.pendingOperatorFX;
    delete proto.pendingOperatorFX;
    expect(compareBoard(mine), `${label} (seed ${seed})`).toEqual(compareBoard(proto));
    expect(mine.rngState, `rng after ${label} (seed ${seed})`).toBe(protoRng.state);
    expect(prototypeFX(fxMine) ?? null, `fx after ${label} (seed ${seed})`).toEqual(fxProto ?? null);
    if (fxProto) tally.fx++;
  };
  check("deal");

  const rivalTurn = () => {
    P.startTurn(proto, 1);
    const started = apply(frozenCopy(mine), 0, { type: "end_turn" });
    if (!started.ok) throw new Error(started.error);
    mine = started.state;
    check("rival income");
    for (let n = 0; ; n++) {
      const acted: boolean = n < 100 && proto.winner === null && P.actAI(proto);
      const cmd = n < 100 && mine.winner === null ? chooseCommand(viewFor(mine, 1)) : null;
      const result = cmd ? apply(frozenCopy(mine), 1, cmd) : null;
      expect(result?.ok ?? false, `rival acted (seed ${seed})`).toBe(acted);
      if (!acted || !result?.ok) break;
      mine = result.state;
      tally.rivalActions++;
      check("rival " + cmd?.type, result.fx);
      if (revisedCrewPresent(mine)) return;
    }
    if (proto.winner !== null) return;
    proto.turn++;
    P.startTurn(proto, 0);
    const back = apply(frozenCopy(mine), 1, { type: "end_turn" });
    if (!back.ok) throw new Error(back.error);
    mine = back.state;
    check("hand back");
  };

  let stalled = 0;
  for (let step = 0; step < 900 && proto.winner === null; step++) {
    const cmd = stalled > 25 ? ({ type: "end_turn" } as const) : pickHumanCommand(mine, q);
    if (cmd.type === "end_turn") {
      if (!legalTurn(mine, 0)) {
        // The prototype has no way out of this state; see the un-stick tests.
        tally.deadEnds++;
        return;
      }
      stalled = 0;
      rivalTurn();
      if (revisedCrewPresent(mine)) {
        tally.revisedStarts++;
        return;
      }
      continue;
    }

    // The public game has long refused a Fixer theft that would overflow the hand.
    // The revised two-target rule enforces that safety in the shared resolver too.
    const p = mine.players[0];
    if (
      cmd.type === "use_operator" &&
      card(cmd.opId).ability === "buy" &&
      illegalCount(p) >= capacity(p) &&
      p.hand.length >= 7
    ) {
      stalled++;
      continue;
    }

    const before = frozenCopy(mine);
    const discards = mine.discard.length;
    const errProto = execProto(P, proto, 0, cmd);
    const rng = createRng(mine.rngState);
    const errMine = execMine(mine, 0, cmd, rng.next);
    mine.rngState = rng.state;
    const fxMine = mine.pendingOperatorFX;
    delete mine.pendingOperatorFX;
    expect(normalizeSwapError(errMine), `${cmd.type} result (seed ${seed})`).toBe(errProto);
    check(cmd.type, fxMine);
    tally.actions++;
    if (errProto === null) stalled = 0;
    else {
      stalled++;
      tally.rejected++;
    }
    if (mine.discard.length < discards) tally.reshuffles++;

    // The public API must agree with the rule functions, except where it is stricter on purpose.
    const pub = apply(before, 0, cmd);
    const stuckCash =
      cmd.type === "cash_pending_legit" &&
      before.phase === "legit_cash" &&
      total(before.players[0].res) >= resourceLimit(before.players[0]);
    if (publicGate(before, cmd)) {
      expect(pub.ok, `public gate on ${cmd.type} (seed ${seed})`).toBe(false);
      tally.gated++;
    } else if (stuckCash) {
      tally.deadEnds++;
      return;
    } else if (errProto !== null) {
      expect(pub).toEqual({ ok: false, error: errMine });
    } else {
      if (!pub.ok) throw new Error(`public ${cmd.type} refused: ${pub.error} (seed ${seed})`);
      const expected = comparable(mine);
      const me = mine.players[0];
      if (mine.winner === null && mine.phase === "play" && total(me.res) > resourceLimit(me))
        expected.phase = "trim";
      expect(comparable(pub.state)).toEqual(expected);
      expect(pub.state.rngState).toBe(mine.rngState);
      expect(pub.fx ?? null).toEqual(fxMine ?? null);
      if (expected.phase !== mine.phase) {
        tally.deadEnds++;
        return;
      }
    }
    if (revisedCrewPresent(mine)) {
      tally.revisedStarts++;
      return;
    }
  }
  if (proto.winner !== null) tally.finished++;
}

describe("seeded games against the prototype engine", () => {
  it(`matches unchanged rules across ${GAMES} seeded games`, () => {
    const tally: Tally = {
      actions: 0,
      rejected: 0,
      rivalActions: 0,
      finished: 0,
      fx: 0,
      gated: 0,
      deadEnds: 0,
      reshuffles: 0,
      revisedStarts: 0,
    };
    for (let seed = 1; seed <= GAMES; seed++) playOneGame(seed, tally);
    console.info("parity tally", JSON.stringify(tally));
    // The fuzz must actually reach the interesting parts of the game.
    expect(tally.finished + tally.revisedStarts).toBeGreaterThan(GAMES * 0.5);
    expect(tally.rejected).toBeGreaterThan(GAMES);
    expect(tally.fx).toBeGreaterThan(GAMES * 0.2);
  }, 120_000);
});

describe("recorded prototype scenarios", () => {
  const scenarios: any[] = JSON.parse(
    readFileSync(new URL("../characterization/scenarios.json", import.meta.url), "utf8"),
  );
  // These old fixtures assert the replaced effects. Revised behavior has direct tests in engine.test.ts.
  const superseded = new Set([
    "S01-CREW-BURBS-001",
    "S01-CREW-BURBS-003",
    "S01-CREW-BURBS-005",
    "S01-CREW-PIPELINE-001",
    "S01-CREW-PIPELINE-003",
    "S01-CREW-MULTI-001",
    "S01-CREW-ARTS-001",
    "S01-CREW-ARTS-002",
    "S01-CREW-CLUB-001",
    "S01-RUFFIAN-002",
    "S01-OPERATOR-REJECT-004",
    "S01-CREW-TRAILER-002",
    "S01-CREW-NIGHT-001",
    "S01-FIXER-003",
    "S01-AI-FUND-004",
  ]);
  const exported = scenarios.filter((s) => s.execution === "exported_rules" && !superseded.has(s.id));

  it("covers the corpus", () => {
    expect(exported.length).toBeGreaterThan(60);
  });

  for (const scenario of exported) {
    it(`${scenario.id}: ${scenario.title}`, () => {
      const rng: Rng = () => scenario.random_source.value;
      let proto: any = scenario.initial_state && structuredClone(scenario.initial_state);
      let mine: any = scenario.initial_state && structuredClone(scenario.initial_state);
      if (proto) proto.rng = rng;

      const aiStepMine = (): boolean => {
        const who = mine.current as Side;
        const cmd = chooseCommand(viewFor(mine, who));
        return cmd !== null && execMine(mine, who, cmd, rng) === null;
      };

      for (const [index, step] of scenario.steps.entries()) {
        const a: any[] = step.args ?? [];
        let outProto: unknown;
        let outMine: unknown;
        switch (step.command) {
          case "start_game":
            proto = P.newState(rng, ...a);
            mine = rules.newState(rng, ...(a as [number?]));
            break;
          case "resolve_cost":
            outProto = P.resolveCost(proto.players[a[0]], ...a.slice(1));
            outMine = resolveCost(mine.players[a[0]], a[1], a[2]);
            break;
          case "collect_income":
            P.startTurn(proto, ...a);
            rules.startTurn(mine, a[0], rng);
            break;
          case "draw_card":
            outProto = P.drawCard(proto, ...a);
            outMine = rules.drawCard(mine, a[0], a[1], a[2] ?? false, rng);
            break;
          case "activate_card":
            outProto = P.activateCard(proto, ...a);
            outMine = rules.activateCard(mine, a[0], a[1], a[2]);
            break;
          case "cash_card":
            outProto = P.cashCard(proto, ...a);
            outMine = rules.cashCard(mine, a[0], a[1], a[2]);
            break;
          case "cash_pending_legit":
            outProto = P.cashPendingLegit(proto, ...a);
            outMine = rules.cashPendingLegit(mine, a[0], a[1], a[2]);
            break;
          case "trade_resources":
            outProto = P.tradeResources(proto, ...a);
            outMine = rules.tradeResources(mine, a[0], a[1], a[2]);
            break;
          case "trade_distributors":
            outProto = P.tradeDistributors(proto, ...a);
            outMine = rules.tradeDistributors(mine, a[0], a[1], a[2]);
            break;
          case "discard_draw_choice":
            outProto = P.discardDrawChoice(proto, ...a);
            outMine = rules.discardDrawChoice(mine, a[0], a[1]);
            break;
          case "use_operator":
            outProto = P.useOperator(proto, ...a);
            outMine = rules.useOperator(mine, a[0], a[1], a[2], a[3]);
            break;
          case "ai_step":
            outProto = P.actAI(proto);
            outMine = aiStepMine();
            break;
          case "run_ai_turn": {
            P.runAI(proto);
            rules.startTurn(mine, 1, rng);
            let guard = 0;
            while (guard++ < 100 && mine.winner === null && aiStepMine()) {
              // keep acting
            }
            if (mine.winner === null) {
              mine.turn++;
              rules.startTurn(mine, 0, rng);
            }
            break;
          }
          case "check_win":
            outProto = P.checkWin(proto);
            outMine = rules.checkWin(mine);
            break;
          case "enforce_capacity":
            P.enforceCapacity(proto, ...a);
            rules.enforceCapacity(mine, a[0]);
            break;
          case "enforce_operator_limit":
            outProto = P.enforceOperatorLimit(proto);
            outMine = rules.enforceOperatorLimit(mine);
            break;
          default:
            throw new Error(`Unmapped scenario command: ${step.command}`);
        }
        expect(outMine ?? null, `step ${index + 1} result`).toEqual(outProto ?? null);
        expect(prototypeFX(mine.pendingOperatorFX) ?? null, `step ${index + 1} fx`).toEqual(
          proto.pendingOperatorFX ?? null,
        );
        expect(compareBoard(mine), `step ${index + 1} state`).toEqual(compareBoard(proto));
      }
    });
  }
});
