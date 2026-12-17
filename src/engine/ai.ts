/**
 * The heuristic rival, ported from the prototype's `actAI`.
 *
 * It only ever sees a `PlayerView` — its own cards and bank, the opponent's
 * active cards, and how many cards remain — and it answers with an ordinary
 * `Command` that goes through `apply` like a human's. A scripted, remote or
 * model-driven player can plug in the same way.
 */
import { COLORS, RUST_BELT, card } from "./cards.ts";
import type { Color, CostColor } from "./cards.ts";
import { apply } from "./commands.ts";
import type { Command } from "./commands.ts";
import {
  activationCost,
  afford,
  autoPayment,
  bizCount,
  capacity,
  cashPayout,
  complete,
  clone,
  emptyBank,
  foe,
  hasCrewBonus,
  illegalCount,
  income,
  legitCount,
  operatorCost,
  operatorCount,
  operatorLimit,
  resourceLimit,
  total,
} from "./state.ts";
import type { GameState, OperatorFx, Phase, PlayerState, Side } from "./state.ts";

/** Everything one player is allowed to know. */
export interface PlayerView {
  who: Side;
  phase: Phase;
  current: Side;
  winner: Side | null;
  me: PlayerState;
  /** The opponent's hand and the deck order are deliberately absent. */
  foe: { active: number[]; handCount: number };
  /** Cards left in the draw pile and discard pile combined. */
  cardsLeft: number;
  pendingDrawDiscard?: number[];
  pendingLegitCash?: number;
}

export function viewFor(s: GameState, who: Side): PlayerView {
  const other = s.players[foe(who)];
  const view: PlayerView = {
    who,
    phase: s.phase,
    current: s.current,
    winner: s.winner,
    me: clone(s.players[who]),
    foe: { active: [...other.active], handCount: other.hand.length },
    cardsLeft: s.deck.length + s.discard.length,
  };
  if (s.pendingDrawDiscard?.who === who) view.pendingDrawDiscard = [...s.pendingDrawDiscard.ids];
  if (s.pendingLegitCash?.who === who) view.pendingLegitCash = s.pendingLegitCash.drawnId;
  return view;
}

type FundingStep =
  { kind: "cash"; id: number; color: Color; extraColor?: Color } | { kind: "trade"; from: Color; to: Color };

const scoreCardForDiscard = (id: number): number =>
  card(id).type === "legit" ? 80 : card(id).type === "illegal" ? 60 : 20;

/** Picks the rival's next command, or null when it has nothing worth doing. */
export function chooseCommand(v: PlayerView): Command | null {
  const p = v.me;
  const other = v.foe;
  if (v.phase === "draw_discard" && v.pendingDrawDiscard) {
    const ids = [...v.pendingDrawDiscard].sort((a, b) => scoreCardForDiscard(a) - scoreCardForDiscard(b));
    return { type: "discard_draw_choice", id: ids[0] as number };
  }
  if (v.phase === "legit_cash" && v.pendingLegitCash !== undefined) {
    const c = card(v.pendingLegitCash);
    return cashPayout(p, c) === 2
      ? { type: "cash_pending_legit", id: c.id, color: c.color, extraColor: c.color }
      : { type: "cash_pending_legit", id: c.id, color: c.color };
  }
  const legal =
    v.phase === "play" && v.winner === null && v.current === v.who && total(p.res) <= resourceLimit(p);
  if (!legal) return null;

  const room = () => illegalCount(p) < capacity(p);
  const score = (id: number): number => {
    const c = card(id);
    const partners = p.active.filter((x) => card(x).type === "illegal" && card(x).crew === c.crew).length;
    return c.type === "legit"
      ? !room()
        ? 120
        : 35
      : c.type === "illegal"
        ? 60 + partners * 25 + (bizCount(p) === 11 ? 200 : 0)
        : 15;
  };
  const possible = (id: number): boolean =>
    card(id).type === "operator"
      ? operatorCount(p) < operatorLimit(p)
      : card(id).type === "legit"
        ? legitCount(p) < 3
        : room();

  // 1. Activate the best business it can already pay for.
  const businesses = p.hand
    .filter((id) => card(id).type !== "operator" && possible(id))
    .sort((a, b) => score(b) - score(a));
  const available = businesses.find((id) => afford(p, activationCost(card(id), p)));
  if (available !== undefined) return { type: "activate", id: available };

  // A Rust Belt swap can complete one of our crews or break a rival's crew.
  if (hasCrewBonus(p, RUST_BELT) && !p.tradedDistributors) {
    const ours = p.active.filter((id) => card(id).type === "illegal" && !complete(p, card(id).crew));
    const theirs = other.active.filter((id) => card(id).type === "illegal");
    for (const ownId of ours) {
      for (const rivalId of theirs) {
        const own = card(ownId);
        const rival = card(rivalId);
        if (own.crew === rival.crew) continue;
        const completes = p.active.filter((id) => card(id).crew === rival.crew).length === 2;
        if ((completes || complete(other, rival.crew)) && afford(p, [...own.cost, ...rival.cost]))
          return { type: "trade_distributors", ownId, rivalId };
      }
    }
  }

  // 2. Use an active operator on the most valuable target it can pay for.
  const targets = other.active
    .filter((id) => card(id).type === "illegal")
    .sort((a, b) => {
      const value = (id: number) => (complete(other, card(id).crew) ? 12 : 5);
      return value(b) - value(a);
    });
  const attacks: { opId: number; targetId: number; cost: CostColor[] }[] = [];
  for (const opId of p.active.filter((id) => card(id).type === "operator"))
    for (const targetId of targets) {
      const op = card(opId);
      const target = card(targetId);
      if (op.ability === "buy" && !room() && p.hand.length >= 7) continue;
      const cost = operatorCost(op, target);
      attacks.push({ opId, targetId, cost });
      if (afford(p, cost)) return { type: "use_operator", opId, targetIds: [targetId] };
    }

  // 3. Otherwise plan a whole payment before sacrificing cards: cash a different
  // card for a missing color, use a legit as wild, or trade. Only the first step
  // is returned; the next decision rechecks the live board.
  const protect = (id: number): boolean => {
    const c = card(id);
    if (c.type === "legit") return legitCount(p) < 3;
    if (c.type === "illegal")
      return (
        [...p.active, ...p.hand].filter((x) => x !== id && card(x).crew === c.crew).length >= 2 ||
        (room() && income(p)[c.color] > 0)
      );
    return false;
  };
  const funding = (cost: readonly CostColor[], keep?: number): FundingStep | null => {
    const bank = { ...p.res };
    const limit = keep === undefined ? 45 : score(keep);
    const donors = p.hand
      .filter((id) => id !== keep && !protect(id) && score(id) <= limit)
      .sort((a, b) => score(a) - score(b));
    const steps: FundingStep[] = [];
    const fixed = emptyBank();
    for (const c of cost) if (c !== "Any") fixed[c]++;
    for (let guard = 0; guard < 20; guard++) {
      if (afford({ res: bank }, cost)) return steps[0] ?? null;
      const missing = COLORS.find((c) => bank[c] < fixed[c]);
      if (missing) {
        const from = COLORS.filter((c) => c !== missing && bank[c] - fixed[c] >= 4).sort(
          (a, b) => bank[b] - fixed[b] - bank[a] + fixed[a],
        )[0];
        if (from) {
          bank[from] -= 4;
          bank[missing]++;
          steps.push({ kind: "trade", from, to: missing });
          continue;
        }
      }
      const index = donors.findIndex(
        (id) =>
          (!missing || card(id).color === missing || card(id).type === "legit") &&
          total(bank) + cashPayout(p, card(id)) <= resourceLimit(p),
      );
      if (index < 0) return null;
      const id = donors.splice(index, 1)[0] as number;
      const color = missing ?? card(id).color;
      bank[color]++;
      if (cashPayout(p, card(id)) === 2) {
        const extraColor = COLORS.find((c) => bank[c] < fixed[c]) ?? color;
        bank[extraColor]++;
        steps.push({ kind: "cash", id, color, extraColor });
      } else steps.push({ kind: "cash", id, color });
    }
    return null;
  };
  const toCommand = (step: FundingStep): Command =>
    step.kind === "cash"
      ? {
          type: "cash",
          id: step.id,
          color: step.color,
          ...(step.extraColor === undefined ? {} : { extraColor: step.extraColor }),
        }
      : { type: "trade", from: step.from, to: step.to };

  for (const id of businesses) {
    const step = funding(activationCost(card(id)), id);
    if (step) return toCommand(step);
  }
  const operators = p.hand.filter((id) => card(id).type === "operator" && possible(id));
  const op = operators.find((id) => afford(p, activationCost(card(id), p)));
  if (op !== undefined) return { type: "activate", id: op };
  for (const attack of attacks) {
    const step = funding(attack.cost);
    if (step) return toCommand(step);
  }
  for (const id of operators) {
    const step = funding(activationCost(card(id), p), id);
    if (step) return toCommand(step);
  }

  // 4. Buy as many draws as the rising price allows.
  if (p.hand.length < 7 && v.cardsLeft > 0 && total(p.res) >= p.drawPrice)
    return {
      type: "draw",
      payment: autoPayment(p, p.drawPrice),
      useDocksBonus: hasCrewBonus(p, "The Docks"),
    };

  // 5. Cash only expendable cards, to fund a draw or free a full hand.
  const spare = p.hand
    .filter((id) => {
      const c = card(id);
      return c.type === "legit"
        ? legitCount(p) >= 3
        : c.type === "operator"
          ? operatorCount(p) >= operatorLimit(p) || !targets.length || operators.length > 1
          : !room() && p.hand.length === 7 && !p.hand.some((x) => card(x).type === "legit") && !protect(id);
    })
    .sort((a, b) => score(a) - score(b));
  const needed = Math.max(0, p.drawPrice - total(p.res));
  const cashable = spare.filter((id) => total(p.res) + cashPayout(p, card(id)) <= resourceLimit(p));
  if (
    v.cardsLeft > 0 &&
    cashable.length &&
    p.drawPrice <= 10 &&
    cashable.reduce((count, id) => count + cashPayout(p, card(id)), 0) >= needed &&
    (needed > 0 || p.hand.length === 7)
  ) {
    const id = cashable[0] as number;
    const c = card(id);
    return cashPayout(p, c) === 2
      ? { type: "cash", id, color: c.color, extraColor: c.color }
      : { type: "cash", id, color: c.color };
  }
  return null;
}

export interface RivalStep {
  state: GameState;
  /** True once the rival has handed the turn back (or the game is over). */
  done: boolean;
  command?: Command;
  fx?: OperatorFx;
}

/** Most actions the rival may take in one turn before it must hand back. */
export const RIVAL_STEP_LIMIT = 100;

/**
 * Advances the rival's turn by one action. When it has nothing left to do — or
 * `stepsTaken` has reached the limit — the turn passes back to the human, whose
 * income is collected as part of the hand-off.
 */
export function rivalStep(state: GameState, stepsTaken = 0): RivalStep {
  if (state.winner !== null || state.current !== 1) return { state, done: true };
  // Let the rival demonstrate activation, then leave its two distributors in
  // place until the learner has a safe target for the operator lesson.
  const guidedLimit = state.tutorial
    ? state.turn === 1
      ? 1
      : state.turn === 2
        ? 0
        : RIVAL_STEP_LIMIT
    : RIVAL_STEP_LIMIT;
  if (stepsTaken < guidedLimit) {
    const command = chooseCommand(viewFor(state, 1));
    if (command) {
      const result = apply(state, 1, command);
      if (result.ok) {
        const step: RivalStep = { state: result.state, done: result.state.winner !== null, command };
        if (result.fx) step.fx = result.fx;
        return step;
      }
    }
  }
  const handBack = apply(state, 1, { type: "end_turn" });
  return { state: handBack.ok ? handBack.state : state, done: true };
}

/** Plays the rival's whole turn at once (tests and headless play). */
export function runRivalTurn(state: GameState): GameState {
  let current = state;
  for (let steps = 0; ; steps++) {
    const step = rivalStep(current, steps);
    current = step.state;
    if (step.done) return current;
  }
}
