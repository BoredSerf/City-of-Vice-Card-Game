/** The public engine API: purity, determinism, the approved turn flow, and safe saves. */
import { describe, expect, it } from "vitest";
import {
  CARDS,
  COLORS,
  RIVAL_STEP_LIMIT,
  apply,
  card,
  chooseCommand,
  emptyBank,
  isZombie,
  legalTurn,
  newGame,
  newTutorial,
  TUTORIAL_CARDS,
  resourceLimit,
  rivalStep,
  runRivalTurn,
  total,
  validateGame,
  viewFor,
} from "../../src/engine/index.ts";
import type { Command, GameState, Side } from "../../src/engine/index.ts";
import { deepFreeze, frozenCopy, invariantViolations } from "./helpers.ts";

function deal(seed = 7, opening = 0): GameState {
  const result = newGame(seed, opening);
  if (!result.ok) throw new Error(result.error);
  return result.state;
}

function must(state: GameState, who: Side, cmd: Command): GameState {
  const result = apply(frozenCopy(state), who, cmd);
  if (!result.ok) throw new Error(`${cmd.type}: ${result.error}`);
  return result.state;
}

/** Rearranges the cards of a dealt game; everything not named goes to the draw pile. */
function arrange(
  base: GameState,
  zones: { active0?: number[]; hand0?: number[]; active1?: number[]; hand1?: number[]; discard?: number[] },
): GameState {
  const s = structuredClone(base);
  s.players[0].active = zones.active0 ?? [];
  s.players[0].hand = zones.hand0 ?? [];
  s.players[1].active = zones.active1 ?? [];
  s.players[1].hand = zones.hand1 ?? [];
  s.discard = zones.discard ?? [];
  const used = new Set([...s.players.flatMap((p) => [...p.active, ...p.hand]), ...s.discard]);
  s.deck = CARDS.map((c) => c.id).filter((id) => !used.has(id));
  return s;
}

/** Plays the human side with the rival's own heuristic, through the public API only. */
function playOut(seed: number, onState?: (s: GameState) => void): GameState {
  let s = deal(seed, seed % 24);
  onState?.(s);
  s = must(s, 0, { type: "collect_income" });
  for (let step = 0; step < 2000 && s.winner === null; step++) {
    if (s.current === 1) s = rivalStep(frozenCopy(s), 0).state;
    else if (s.phase === "trim") {
      const color = [...COLORS].sort((a, b) => s.players[0].res[b] - s.players[0].res[a])[0]!;
      s = must(s, 0, { type: "trim", color });
    } else {
      const cmd = chooseCommand(viewFor(s, 0));
      const result = cmd ? apply(frozenCopy(s), 0, cmd) : null;
      if (result?.ok) s = result.state;
      else if (legalTurn(s, 0)) s = runRivalTurn(must(s, 0, { type: "end_turn" }));
      else throw new Error(`human stuck in ${s.phase} (seed ${seed})`);
    }
    onState?.(s);
  }
  return s;
}

describe("newGame", () => {
  it("deals the opening position", () => {
    const s = deal(42, 0);
    expect(s.players[0].active).toEqual([0]);
    expect(s.players[1].active).toHaveLength(1);
    const rival = card(s.players[1].active[0]!);
    expect(rival.type).toBe("illegal");
    expect(rival.crew).not.toBe(card(0).crew);
    expect(rival.color).not.toBe(card(0).color);
    expect(s.players.map((p) => p.hand.length)).toEqual([3, 3]);
    expect(s.deck).toHaveLength(28);
    expect([s.phase, s.current, s.turn, s.winner]).toEqual(["ready", 0, 1, null]);
    expect(invariantViolations(s)).toEqual([]);
  });

  it("is reproducible from the seed and differs between seeds", () => {
    expect(deal(99, 5)).toEqual(deal(99, 5));
    expect(deal(99, 5).deck).not.toEqual(deal(100, 5).deck);
  });

  it("rejects anything that is not a distributor (PD-002)", () => {
    for (const opening of [24, 30, 36, -1, 1.5, Number.NaN])
      expect(newGame(1, opening)).toEqual({ ok: false, error: "Choose a distributor to open with." });
  });
});

describe("turn flow (PD-002)", () => {
  it("collects opening income once and rejects a repeat without changing state", () => {
    const ready = deal();
    const playing = must(ready, 0, { type: "collect_income" });
    expect(playing.phase).toBe("play");
    expect(total(playing.players[0].res)).toBe(1);
    const again = apply(deepFreeze(playing), 0, { type: "collect_income" });
    expect(again).toEqual({ ok: false, error: "Income has already been collected." });
  });

  it("ending a turn collects the next player's income automatically, in both directions", () => {
    const playing = must(deal(), 0, { type: "collect_income" });
    const rivalTurn = must(playing, 0, { type: "end_turn" });
    expect([rivalTurn.current, rivalTurn.phase, rivalTurn.turn]).toEqual([1, "play", 1]);
    expect(total(rivalTurn.players[1].res)).toBe(1);
    expect(rivalTurn.logs[0]?.msg).toBe("Rival collects 1 resources.");

    const back = must(rivalTurn, 1, { type: "end_turn" });
    expect([back.current, back.phase, back.turn]).toEqual([0, "play", 2]);
    expect(total(back.players[0].res)).toBe(2);
    expect(apply(back, 0, { type: "collect_income" }).ok).toBe(false);
  });

  it("only lets the player whose turn it is act", () => {
    const playing = must(deal(), 0, { type: "collect_income" });
    for (const cmd of [
      { type: "end_turn" },
      { type: "collect_income" },
      { type: "trade", from: "Green", to: "Blue" },
    ] as Command[])
      expect(apply(frozenCopy(playing), 1, cmd).ok).toBe(false);
  });

  it("runs a whole rival turn step by step and hands back", () => {
    const start = must(must(deal(3, 4), 0, { type: "collect_income" }), 0, { type: "end_turn" });
    let stepped = start;
    for (let n = 0; ; n++) {
      const step = rivalStep(frozenCopy(stepped), n);
      stepped = step.state;
      if (step.done) break;
      expect(step.command).toBeDefined();
    }
    expect(stepped).toEqual(runRivalTurn(start));
    expect([stepped.current, stepped.turn]).toEqual([0, 2]);
  });

  it("forces the rival to hand back at the step limit", () => {
    const start = must(must(deal(3, 4), 0, { type: "collect_income" }), 0, { type: "end_turn" });
    const step = rivalStep(frozenCopy(start), RIVAL_STEP_LIMIT);
    expect(step.done).toBe(true);
    expect(step.command).toBeUndefined();
    expect(step.state.current).toBe(0);
  });
});

describe("rejections", () => {
  const wrong: Command[] = [
    { type: "activate", id: 99 },
    { type: "activate", id: -1 },
    { type: "cash", id: 35, color: "Green" },
    { type: "draw", payment: [] },
    { type: "draw", payment: ["Green", "Green", "Green"] },
    { type: "trade", from: "Green", to: "Green" },
    { type: "trade_distributors", ownId: 0, rivalId: 0 },
    { type: "use_operator", opId: 30, targetIds: [] },
    { type: "use_operator", opId: 0, targetIds: [1] },
    { type: "discard_draw_choice", id: 0 },
    { type: "cash_pending_legit", id: 24, color: "Green" },
    { type: "trim", color: "Green" },
    { type: "bogus" } as unknown as Command,
  ];

  it("never change state and always explain why", () => {
    let checked = 0;
    playOut(11, (s) => {
      if (s.winner !== null || s.current !== 0 || s.phase !== "play") return;
      const before = JSON.stringify(s);
      for (const cmd of wrong) {
        const result = apply(deepFreeze(structuredClone(s)), 0, cmd);
        if (result.ok) continue; // some are legal in some states
        expect(typeof result.error).toBe("string");
        expect(result.error.length).toBeGreaterThan(0);
        checked++;
      }
      expect(JSON.stringify(s)).toBe(before);
    });
    expect(checked).toBeGreaterThan(100);
  });

  it("refuse a draw into a full hand and a Fixer buy with nowhere to put the card", () => {
    const base = must(deal(), 0, { type: "collect_income" });
    const full = arrange(base, { active0: [0], hand0: [1, 2, 3, 4, 5, 6, 7], active1: [22] });
    full.players[0].res = { ...emptyBank(), Green: 3 };
    expect(apply(frozenCopy(full), 0, { type: "draw", payment: ["Green"] })).toEqual({
      ok: false,
      error: "Hand full: activate, cash, or discard a card.",
    });

    const fixer = arrange(base, { active0: [0, 1, 2, 34], hand0: [3, 4, 5, 6, 7, 8, 9], active1: [22] });
    fixer.players[0].res = { ...emptyBank(), Blue: 2 };
    expect(apply(frozenCopy(fixer), 0, { type: "use_operator", opId: 34, targetIds: [22] })).toEqual({
      ok: false,
      error: "Your hand and distributor slots are full.",
    });
  });
});

describe("fixes for states that froze the prototype", () => {
  it("lets the human cash a forced legit at the resource limit, then trim", () => {
    const base = must(deal(), 0, { type: "collect_income" });
    const stuck = arrange(base, { active0: [0, 24, 25, 26], hand0: [27], active1: [22] });
    stuck.phase = "legit_cash";
    stuck.pendingLegitCash = { who: 0, drawnId: 27 };
    stuck.players[0].res = { ...emptyBank(), Green: 10 };
    expect(total(stuck.players[0].res)).toBe(resourceLimit(stuck.players[0]));

    const cashed = must(stuck, 0, { type: "cash_pending_legit", id: 27, color: "Blue" });
    expect(cashed.phase).toBe("trim");
    expect(cashed.pendingLegitCash).toBeUndefined();
    expect(cashed.discard).toContain(27);
    const trimmed = must(cashed, 0, { type: "trim", color: "Green" });
    expect(trimmed.phase).toBe("play");
    expect(trimmed.players[0].res).toMatchObject({ Green: 9, Blue: 1 });
  });
});

describe("whole games through the public API", () => {
  it("keep every invariant after every step and always finish", () => {
    const reasons = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) {
      const final = playOut(seed, (s) => expect(invariantViolations(s), `seed ${seed}`).toEqual([]));
      expect(final.winner, `seed ${seed} finished`).not.toBeNull();
      expect(final.phase).toBe("over");
      if (final.winReason) reasons.add(final.winReason);
    }
    expect([...reasons].sort()).toEqual(["elimination", "expansion"]);
  });

  it("replay identically from the same seed", () => {
    expect(playOut(21)).toEqual(playOut(21));
  });
});

describe("what the rival can see", () => {
  it("excludes the opponent's hand and the order of the piles", () => {
    playOut(5, (s) => {
      if (s.winner !== null) return;
      const view = viewFor(s, 1);
      const hidden = structuredClone(s);
      // Swap the human's hand with cards from the draw pile and reverse both piles.
      const hand = hidden.players[0].hand;
      const swapped = hidden.deck.splice(0, Math.min(hand.length, hidden.deck.length));
      hidden.deck.push(...hand.splice(0, swapped.length));
      hand.push(...swapped);
      hidden.deck.reverse();
      hidden.discard.reverse();
      expect(viewFor(hidden, 1)).toEqual(view);
      expect(chooseCommand(viewFor(hidden, 1))).toEqual(chooseCommand(view));
      expect(JSON.stringify(view)).not.toContain('"deck"');
    });
  });
});

describe("validateGame", () => {
  /** A mid-game save as it would come back from storage. */
  const saved = (): GameState => {
    const playing = must(deal(8, 2), 0, { type: "collect_income" });
    return JSON.parse(JSON.stringify(runRivalTurn(must(playing, 0, { type: "end_turn" }))));
  };

  it("accepts every state of a real game after a JSON round trip", () => {
    playOut(13, (s) => expect(validateGame(JSON.parse(JSON.stringify(s)))).toEqual(s));
  });

  it("rejects malformed, impossible and unsupported saves", () => {
    const edits: ((s: any) => void)[] = [
      (s) => (s.version = 99),
      (s) => delete s.players,
      (s) => s.players.pop(),
      (s) => s.deck.push(s.deck[0]),
      (s) => s.deck.pop(),
      (s) => (s.deck[0] = 36),
      (s) => (s.players[0].res.Green = -1),
      (s) => (s.players[0].res.Green = 1.5),
      (s) => delete s.players[1].res.Purple,
      (s) => (s.players[0].drawPrice = 0),
      (s) => s.players[0].suspended.push(s.players[1].active[0]),
      (s) => (s.phase = "intercept"),
      (s) => (s.phase = "over"),
      (s) => (s.winner = 1),
      (s) => (s.current = 2),
      (s) => (s.turn = 0),
      (s) => (s.rngState = -5),
      (s) => (s.rngState = 2 ** 32),
      (s) => (s.logs = "none"),
      (s) => s.logs.push({ turn: 1, side: 0 }),
      (s) => (s.phase = "legit_cash"),
      (s) => (s.phase = "draw_discard"),
      (s) => (s.pendingLegitCash = { who: 0, drawnId: 0 }),
    ];
    for (const [index, edit] of edits.entries()) {
      const copy = saved();
      edit(copy);
      expect(validateGame(copy), `edit ${index}`).toBeNull();
    }
    for (const junk of [null, undefined, 7, "save", [], {}]) expect(validateGame(junk)).toBeNull();
  });

  it("drops unknown fields instead of trusting them", () => {
    const copy: any = saved();
    copy.pendingOperatorFX = { who: 0, opId: 30, targets: [], destinations: [] };
    copy.extra = "<script>";
    const clean = validateGame(copy);
    expect(clean).not.toBeNull();
    expect(clean).not.toHaveProperty("extra");
    expect(clean).not.toHaveProperty("pendingOperatorFX");
  });
});

describe("free hand discard", () => {
  it("makes room in a full hand even when the resource bank is full", () => {
    const s = arrange(deal(), { active0: [0], hand0: [1, 2, 3, 4, 5, 24, 30], active1: [22] });
    s.phase = "play";
    s.players[0].res = { ...emptyBank(), Green: resourceLimit(s.players[0]) };
    expect(apply(s, 0, { type: "draw", payment: ["Green"] }).ok).toBe(false);
    expect(apply(s, 0, { type: "cash", id: 24, color: "Green" }).ok).toBe(false);
    const after = must(s, 0, { type: "discard_hand", id: 24 });
    expect(after.players[0].hand).toEqual([1, 2, 3, 4, 5, 30]);
    expect(after.players[0].res).toEqual(s.players[0].res);
    expect(after.discard).toEqual([24]);
    expect(after.current).toBe(s.current);
    expect(after.turn).toBe(s.turn);
    expect(after.phase).toBe("play");
    expect(must(after, 0, { type: "draw", payment: ["Green"] }).players[0].hand).toHaveLength(7);
  });

  it("supports both players even with no resources, but only for their own hand in normal play", () => {
    const s = arrange(deal(), {
      active0: [0],
      hand0: [1, 2, 3, 4, 5, 6, 30],
      active1: [22],
      hand1: [7, 8, 9, 10, 11, 12, 24],
    });
    s.phase = "play";
    expect(apply(s, 0, { type: "discard_hand", id: 0 }).ok).toBe(false);
    expect(apply(s, 0, { type: "discard_hand", id: 24 }).ok).toBe(false);
    expect(apply(s, 1, { type: "discard_hand", id: 24 }).ok).toBe(false);
    const after = must(s, 0, { type: "discard_hand", id: 30 });
    expect(after.players[0].res).toEqual(emptyBank());
    expect(apply(after, 0, { type: "discard_hand", id: 1 })).toEqual({
      ok: false,
      error: "You can only discard when your hand is full.",
    });
    s.current = 1;
    expect(must(s, 1, { type: "discard_hand", id: 24 }).players[1].res).toEqual(emptyBank());
    s.phase = "draw_discard";
    expect(apply(s, 1, { type: "discard_hand", id: 24 }).ok).toBe(false);
  });
});

describe("revised crew bonuses", () => {
  it("Club Circuit cashes an inactive legit for two chosen resources, including matching colors", () => {
    const s = arrange(deal(), { active0: [3, 4, 5], hand0: [24, 25, 6], active1: [22] });
    s.phase = "play";
    s.players[0].res = emptyBank();
    expect(apply(s, 0, { type: "cash", id: 24, color: "Purple" }).ok).toBe(false);
    expect(apply(s, 0, { type: "cash", id: 6, color: card(6).color, extraColor: "Blue" }).ok).toBe(false);
    const mixed = must(s, 0, { type: "cash", id: 24, color: "Purple", extraColor: "Blue" });
    expect(mixed.discard).toEqual([24]);
    expect(mixed.players[0].res).toMatchObject({ Purple: 1, Blue: 1, Green: 0 });
    const same = must(mixed, 0, { type: "cash", id: 25, color: "Yellow", extraColor: "Yellow" });
    expect(same.players[0].res.Yellow).toBe(2);
    expect(same.discard).toEqual([24, 25]);
    const ordinary = must(same, 0, { type: "cash", id: 6, color: card(6).color });
    expect(total(ordinary.players[0].res)).toBe(5);
    const short = arrange(s, { active0: [3, 4], hand0: [24], active1: [22] });
    expect(apply(short, 0, { type: "cash", id: 24, color: "Purple", extraColor: "Blue" }).ok).toBe(false);
    expect(must(short, 0, { type: "cash", id: 24, color: "Purple" }).players[0].res.Purple).toBe(1);
    s.players[0].res.Green = 9;
    expect(apply(s, 0, { type: "cash", id: 24, color: "Purple", extraColor: "Blue" }).ok).toBe(false);
  });

  it("still resolves a forced legit cash with Club Circuit and trims excess for either side", () => {
    const s = arrange(deal(), { active0: [3, 4, 5, 24, 25, 26], hand0: [27], active1: [22] });
    s.phase = "legit_cash";
    s.pendingLegitCash = { who: 0, drawnId: 27 };
    s.players[0].res = { ...emptyBank(), Green: 10 };
    let cashed = must(s, 0, { type: "cash_pending_legit", id: 27, color: "Blue", extraColor: "White" });
    expect(cashed.pendingLegitCash).toBeUndefined();
    expect(cashed.discard).toContain(27);
    expect(cashed.players[0].res).toMatchObject({ Blue: 1, White: 1 });
    expect(cashed.phase).toBe("trim");
    cashed = must(cashed, 0, { type: "trim", color: "Green" });
    cashed = must(cashed, 0, { type: "trim", color: "Green" });
    expect(cashed.phase).toBe("play");
    const rival = structuredClone(s);
    rival.players.reverse();
    rival.current = 1;
    rival.pendingLegitCash = { who: 1, drawnId: 27 };
    const step = rivalStep(rival, 0);
    expect(step.command).toMatchObject({ type: "cash_pending_legit", id: 27, extraColor: "White" });
    expect(step.state.phase).toBe("play");
    expect(step.state.players[1].res.White).toBe(2);
    expect(total(step.state.players[1].res)).toBe(10);
  });

  it("Club Circuit no longer gives operators a second target; Trailer Park still blocks theft", () => {
    let s = arrange(deal(), { active0: [3, 4, 5, 30, 34], active1: [6, 7, 8] });
    s.phase = "play";
    s.players[0].res = { ...emptyBank(), Green: 2, White: 2 };
    expect(apply(s, 0, { type: "use_operator", opId: 30, targetIds: [6, 7] })).toEqual({
      ok: false,
      error: "Choose one target.",
    });
    s = must(s, 0, { type: "use_operator", opId: 34, targetIds: [8] });
    expect(s.players[1].active).not.toContain(8);
    expect(s.players[1].hand).toContain(8);
    expect(s.players[0].active).not.toContain(8);
  });

  it("The Burbs waives activation, not the ability cost, and no longer draws at income", () => {
    let s = arrange(deal(), { active0: [9, 10, 11], hand0: [30], active1: [3, 4] });
    s = must(s, 0, { type: "collect_income" });
    expect(s.players[0].hand).toEqual([30]);
    const bank = s.players[0].res;
    expect(chooseCommand(viewFor(s, 0))).toEqual({ type: "activate", id: 30 });
    s = must(s, 0, { type: "activate", id: 30 });
    expect(s.players[0].res).toEqual(bank);
    expect(apply(s, 0, { type: "use_operator", opId: 30, targetIds: [4] }).ok).toBe(false);
    s.players[0].res.Blue = 1;
    s = must(s, 0, { type: "use_operator", opId: 30, targetIds: [4] });
    expect(s.players[0].res.Blue).toBe(0);
    expect(s.discard).toContain(4);
  });

  it("The Rust Belt swaps active distributors for free, only once in a turn", () => {
    let s = arrange(deal(), { active0: [12, 13, 14, 0, 24], active1: [3, 4] });
    s.phase = "play";
    s.players[0].res = emptyBank();
    s = must(s, 0, { type: "trade_distributors", ownId: 0, rivalId: 3 });
    expect(s.players[0].active).toContain(3);
    expect(s.players[1].active).toContain(0);
    expect(s.players[0].res).toEqual(emptyBank());
    expect(apply(s, 0, { type: "trade_distributors", ownId: 3, rivalId: 0 }).ok).toBe(false);
    s = must(must(s, 0, { type: "end_turn" }), 1, { type: "end_turn" });
    expect(apply(s, 0, { type: "trade_distributors", ownId: 3, rivalId: 0 }).ok).toBe(true);
  });

  it("lets the rival choose a worthwhile free swap with an empty bank", () => {
    const s = arrange(deal(), { active0: [0, 1, 2], active1: [12, 13, 14, 3, 24] });
    s.current = 1;
    s.phase = "play";
    s.players[1].res = emptyBank();
    const cmd = chooseCommand(viewFor(s, 1));
    expect(cmd).toEqual({ type: "trade_distributors", ownId: 3, rivalId: 0 });
    if (!cmd) throw new Error("The rival passed on the free swap");
    const next = must(s, 1, cmd);
    expect(next.players[1].res).toEqual(emptyBank());
    expect(next.players[1].tradedDistributors).toBe(true);
  });

  it("The Rust Belt does not intercept a rival operator anymore", () => {
    let s = arrange(deal(), { active0: [0, 30], active1: [12, 13, 14] });
    s.phase = "play";
    s.players[0].res.Black = 1;
    s.players[1].res.Green = 1;
    s = must(s, 0, { type: "use_operator", opId: 30, targetIds: [12] });
    expect(s.players[1].res.Green).toBe(1);
    expect(s.discard).toEqual(expect.arrayContaining([12, 30]));
  });

  it("Arts District has no location-based slot cap, but three active locations are needed for expansion", () => {
    let s = arrange(deal(), {
      active0: [18, 19, 20, 0, 1, 2, 3, 4, 5, 6],
      hand0: [24, 25, 26, 7],
      active1: [22],
    });
    s.phase = "play";
    s.players[0].res = { Green: 2, Blue: 1, Black: 3, White: 0, Yellow: 0, Purple: 1 };
    s = must(s, 0, { type: "activate", id: 7 });
    s = must(s, 0, { type: "activate", id: 24, picks: ["Green"] });
    expect(s.winner).toBeNull();
    s = must(s, 0, { type: "activate", id: 25, picks: ["Black"] });
    expect(s.winner).toBeNull();
    s = must(s, 0, { type: "activate", id: 26, picks: ["Purple"] });
    expect(s.winner).toBe(0);
    expect(s.winReason).toBe("expansion");
  });

  it("losing Arts District restores ordinary capacity", () => {
    let s = arrange(deal(), { active0: [0, 30], active1: [18, 19, 20, 1, 2] });
    s.phase = "play";
    s.players[0].res.Purple = 1;
    s = must(s, 0, { type: "use_operator", opId: 30, targetIds: [18] });
    expect(s.players[1].active).toHaveLength(3);
    expect(s.players[1].suspended).toEqual([2]);
  });
});

describe("zombie variants", () => {
  it("keeps a first-time Hitman victim concealed through saves and reveals it on a redraw", () => {
    const game = arrange(deal(), { active0: [0, 30], active1: [3, 4] });
    game.phase = "play";
    game.players[0].res.Yellow = 1;
    game.players[0].res.Green = 1;
    expect(validateGame(game)?.zombieIds).toBeUndefined();
    const hit = apply(frozenCopy(game), 0, { type: "use_operator", opId: 30, targetIds: [3] });
    expect(hit.ok).toBe(true);
    if (!hit.ok) return;
    const saved = validateGame(JSON.parse(JSON.stringify(hit.state)));
    expect(saved?.zombieIds).toEqual([3]);
    expect(hit.fx?.killedIds).toEqual([3]);
    expect(saved?.concealedZombieIds).toEqual([3]);
    expect(isZombie(hit.state, 3)).toBe(false);
    expect(isZombie(saved!, 3)).toBe(false);
    expect(isZombie(validateGame({ ...hit.state, concealedZombieIds: undefined })!, 3)).toBe(true);
    expect(validateGame({ ...hit.state, concealedZombieIds: [4] })).toBeNull();
    expect(isZombie(hit.state, 30)).toBe(false);
    expect(hit.state.discard).toEqual([3, 30]);
    expect(validateGame({ ...hit.state, zombieIds: [30] })).toBeNull();
    expect(validateGame({ ...hit.state, zombieIds: [3, 3] })).toBeNull();
    // Reorder valid zones as if the card just came off the reshuffled pile.
    const reload = saved!;
    reload.discard = reload.discard.filter((id) => id !== 3);
    reload.deck.push(3);
    const draw = must(reload, 0, { type: "draw", payment: ["Green"] });
    expect(draw.players[0].hand).toContain(3);
    expect(isZombie(draw, 3)).toBe(true);
  });

  it("keeps the rival's redraw private, then reveals the card on activation without concealing it again", () => {
    const game = arrange(deal(), { active0: [0, 30, 31], active1: [3, 4] });
    game.phase = "play";
    game.players[0].res.Yellow = 2;
    const hit = must(game, 0, { type: "use_operator", opId: 30, targetIds: [3] });
    hit.discard = hit.discard.filter((id) => id !== 3);
    hit.deck.push(3);
    const rivalTurn = must(hit, 0, { type: "end_turn" });
    rivalTurn.players[1].res.Yellow = 2;
    const drawn = must(rivalTurn, 1, { type: "draw", payment: ["Yellow"] });
    expect(drawn.players[1].hand).toContain(3);
    expect(isZombie(drawn, 3)).toBe(false);
    const played = must(drawn, 1, { type: "activate", id: 3 });
    expect(isZombie(played, 3)).toBe(true);
    const humanTurn = must(played, 1, { type: "end_turn" });
    const killedAgain = must(humanTurn, 0, { type: "use_operator", opId: 31, targetIds: [3] });
    expect(isZombie(killedAgain, 3)).toBe(true);
    expect(killedAgain.zombieIds).toEqual([3]);
  });

  it("does not zombify protected escapes, bounced or stolen distributors, or ordinary discards", () => {
    const protectedGame = arrange(deal(), {
      active0: [0, 30],
      hand0: [1, 2, 3, 4, 5, 9, 10],
      active1: [6, 7, 8],
    });
    protectedGame.phase = "play";
    protectedGame.players[0].res[card(6).color] = 1;
    const escaped = must(protectedGame, 0, { type: "use_operator", opId: 30, targetIds: [6] });
    expect(escaped.players[1].hand).toContain(6);
    expect(must(escaped, 0, { type: "discard_hand", id: 1 }).zombieIds).toBeUndefined();
    for (const opId of [32, 34]) {
      const state = arrange(deal(), { active0: [0, opId], active1: [3, 4] });
      state.phase = "play";
      state.players[0].res.Yellow = 2;
      expect(must(state, 0, { type: "use_operator", opId, targetIds: [3] }).zombieIds).toBeUndefined();
    }
  });
});

describe("tutorial", () => {
  it("deals only Leaf, Crystal, Powder and Hitmen, and blocks trades into other colors", () => {
    const s = newTutorial(7);
    const cards = [...s.players.flatMap((p) => [...p.active, ...p.hand]), ...s.deck];
    expect(new Set(cards).size).toBe(TUTORIAL_CARDS.length);
    expect(cards.slice().sort((a, b) => a - b)).toEqual(TUTORIAL_CARDS.map((c) => c.id));
    expect(cards.every((id) => ["Green", "Blue", "White"].includes(card(id).color))).toBe(true);
    expect(cards.filter((id) => card(id).type === "operator").sort((a, b) => a - b)).toEqual([30, 31]);
    const standard = deal();
    const standardIds = [...standard.players.flatMap((p) => [...p.active, ...p.hand]), ...standard.deck];
    expect(standardIds.filter((id) => card(id).type === "operator").sort((a, b) => a - b)).toEqual([
      30, 31, 32, 33, 34, 35,
    ]);
    const ready = must(s, 0, { type: "collect_income" });
    ready.players[0].res = { ...emptyBank(), Green: 4 };
    expect(apply(ready, 0, { type: "trade", from: "Green", to: "Black" }).ok).toBe(false);
    expect(apply(ready, 0, { type: "trade", from: "Green", to: "White" }).ok).toBe(true);
  });

  it("deals random starters and guarantees a matching first move for both sides", () => {
    const starts = new Set<number>();
    for (let seed = 1; seed <= 50; seed++) {
      const s = newTutorial(seed);
      starts.add(s.players[0].active[0]!);
      const lesson = s.tutorialLesson!;
      expect(s.players[0].hand).toContain(lesson.cashId);
      expect(s.deck.at(-1)).toBe(lesson.activateId);
      expect(card(lesson.cashId).type).toBe("illegal");
      expect(card(lesson.activateId).type).toBe("illegal");
      expect(card(lesson.activateId).color).toBe(card(lesson.cashId).color);
      expect(card(lesson.cashId).color).not.toBe(card(s.players[0].active[0]!).color);
      for (const p of s.players) {
        expect(p.active).toHaveLength(1);
        const starter = card(p.active[0]!);
        expect(starter.type).toBe("illegal");
        expect(p.hand.filter((id) => card(id).type === "illegal").map((id) => card(id).color)).toEqual([
          "Green",
          "Blue",
          "White",
        ]);
        expect(p.hand.some((id) => card(id).color === starter.color)).toBe(true);
      }
    }
    expect(starts.size).toBeGreaterThan(1);
  });

  it("funds a real operator and legit business lesson for every starter color", () => {
    const colors = new Set<string>();
    for (let seed = 1; seed <= 50; seed++) {
      let s = newTutorial(seed);
      const lesson = s.tutorialLesson!;
      const color = card(s.players[0].active[0]!).color;
      colors.add(color);
      const match = s.players[0].hand.find((id) => card(id).type === "illegal" && card(id).color === color)!;
      s = must(s, 0, { type: "collect_income" });
      s = must(s, 0, { type: "activate", id: match });
      s = runRivalTurn(must(s, 0, { type: "end_turn" }));
      expect(s.players[1].active).toHaveLength(2);
      s = must(s, 0, { type: "draw", payment: [color] });
      s = must(s, 0, { type: "cash", id: lesson.cashId, color: card(lesson.cashId).color });
      s = must(s, 0, { type: "activate", id: lesson.activateId });
      s = runRivalTurn(must(s, 0, { type: "end_turn" }));
      s = must(s, 0, { type: "activate", id: lesson.operatorId });
      s = must(s, 0, { type: "use_operator", opId: lesson.operatorId, targetIds: [lesson.targetId] });
      expect(s.discard).toContain(lesson.operatorId);
      expect(s.players[1].active).not.toContain(lesson.targetId);
      s = must(s, 0, { type: "activate", id: lesson.legitId });
      expect(s.players[0].active).toContain(lesson.legitId);
      expect(s.winner).toBeNull();
    }
    expect(colors.size).toBe(3);
  });

  it("keeps playing after the third distributor and wins at six, without counting legit businesses", () => {
    let s = arrange(newTutorial(7), { active0: [0, 2], hand0: [4, 5, 8, 11, 24], active1: [13] });
    s.phase = "play";
    s.players[0].res = { ...emptyBank(), Green: 3, Blue: 1, White: 2 };
    s = must(s, 0, { type: "activate", id: 4 });
    expect(s.winner).toBeNull();
    // The same distributor slot rules apply: a legit business opens room for more.
    expect(apply(s, 0, { type: "activate", id: 5 }).ok).toBe(false);
    s = must(s, 0, { type: "activate", id: 24, picks: ["Green"] });
    s = must(s, 0, { type: "activate", id: 5 });
    expect(s.winner).toBeNull();
    const standard = structuredClone(s);
    delete standard.tutorial;
    expect(must(standard, 0, { type: "activate", id: 8 }).winner).toBeNull();
    s = must(s, 0, { type: "activate", id: 8 });
    expect(s.winner).toBeNull();
    expect(must(s, 0, { type: "activate", id: 11 }).winner).toBe(0);
  });
});
