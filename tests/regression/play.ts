/** A seeded stand-in for the human player, shared by the regression records. */
import {
  COLORS,
  HAND_LIMIT,
  RUST_BELT,
  TUTORIAL_COLORS,
  afford,
  apply,
  card,
  cashPayout,
  chooseCommand,
  createRng,
  hasCrewBonus,
  newGame,
  rivalStep,
  viewFor,
} from "../../src/engine/index.ts";
import type { Color, Command, GameState } from "../../src/engine/index.ts";
import { crewPositions } from "./positions.ts";

export type Rng = () => number;
const pick = <T>(items: readonly T[], q: Rng): T => items[Math.floor(q() * items.length)] as T;

/** A move that uses a crew bonus or the free discard, when one is available. */
function bonusMove(s: GameState, q: Rng): Command | null {
  const p = s.players[0];
  const rival = s.players[1];
  const inHand = (type: string) => p.hand.filter((id) => card(id).type === type);
  const distributors = (ids: readonly number[]) => ids.filter((id) => card(id).type === "illegal");
  const options: Command[] = [];
  if (hasCrewBonus(p, RUST_BELT) && !p.tradedDistributors) {
    // Prefer a swap the bank can pay for; both cards' activation costs are due.
    const pairs = distributors(p.active).flatMap((ownId) =>
      distributors(rival.active).map((rivalId) => ({ ownId, rivalId })),
    );
    const payable = pairs.filter(({ ownId, rivalId }) =>
      afford(p, [...card(ownId).cost, ...card(rivalId).cost]),
    );
    const pair = payable.length ? pick(payable, q) : pairs.length ? pick(pairs, q) : null;
    if (pair) options.push({ type: "trade_distributors", ...pair });
  }
  if (hasCrewBonus(p, "Club Circuit") && inHand("legit").length)
    options.push({
      type: "cash",
      id: pick(inHand("legit"), q),
      color: pick(COLORS, q),
      extraColor: pick(COLORS, q),
    });
  if (hasCrewBonus(p, "The Burbs") && inHand("operator").length)
    options.push({ type: "activate", id: pick(inHand("operator"), q) });
  if (hasCrewBonus(p, "Arts District") && inHand("illegal").length)
    options.push({ type: "activate", id: pick(inHand("illegal"), q) });
  if (p.hand.length >= HAND_LIMIT) options.push({ type: "discard_hand", id: pick(p.hand, q) });
  return options.length ? pick(options, q) : null;
}

/** A stand-in for the human: often the rival's own policy, otherwise a bonus move or a random, sometimes invalid, one. */
export function humanCommand(s: GameState, q: Rng): Command {
  const p = s.players[0];
  const rival = s.players[1];
  const colors: readonly Color[] = s.tutorial && q() < 0.9 ? TUTORIAL_COLORS : COLORS;
  const color = () => pick(colors, q);
  const anyId = () => Math.floor(q() * 36);
  const fromHand = () => (p.hand.length && q() < 0.9 ? pick(p.hand, q) : anyId());
  const cash = (type: "cash" | "cash_pending_legit", id: number): Command => {
    const own = card(id);
    const first = q() < 0.8 ? own.color : color();
    // Club Circuit pays two; usually send the second colour, sometimes forget it or add one that is not due.
    const wantsTwo = cashPayout(p, own) === 2 ? q() < 0.85 : q() < 0.05;
    return wantsTwo ? { type, id, color: first, extraColor: color() } : { type, id, color: first };
  };

  if (s.phase === "ready") return { type: "collect_income" };
  if (s.phase === "trim") {
    const held = COLORS.filter((c) => p.res[c] > 0);
    return { type: "trim", color: held.length && q() < 0.95 ? pick(held, q) : color() };
  }
  if (s.phase === "draw_discard") {
    const ids = s.pendingDrawDiscard?.ids ?? [];
    return { type: "discard_draw_choice", id: ids.length && q() < 0.9 ? pick(ids, q) : anyId() };
  }
  if (s.phase === "legit_cash") {
    const legits = p.hand.filter((id) => card(id).type === "legit");
    return cash("cash_pending_legit", legits.length && q() < 0.9 ? pick(legits, q) : anyId());
  }

  const r = q();
  if (r < 0.3) {
    const bonus = bonusMove(s, q);
    if (bonus) return bonus;
  }
  if (r < 0.6) return chooseCommand(viewFor(s, 0)) ?? { type: "end_turn" };
  if (r < 0.66) return { type: "end_turn" };
  const wild = (id: number) => card(id).cost.filter((c) => c === "Any").length;
  const picks = (n: number): Color[] => Array.from({ length: n }, color);
  switch (Math.floor(q() * 8)) {
    case 0: {
      const id = fromHand();
      return q() < 0.6 ? { type: "activate", id } : { type: "activate", id, picks: picks(wild(id)) };
    }
    case 1:
      return cash("cash", fromHand());
    case 2: {
      const payment = q() < 0.75 ? paymentFor(p.res, p.drawPrice) : picks(Math.floor(q() * 4));
      return { type: "draw", payment, useDocksBonus: q() < 0.5 };
    }
    case 3:
      return { type: "trade", from: color(), to: color() };
    case 4: {
      const ownId = p.active.length && q() < 0.9 ? pick(p.active, q) : anyId();
      const rivalId = rival.active.length && q() < 0.9 ? pick(rival.active, q) : anyId();
      return q() < 0.7
        ? { type: "trade_distributors", ownId, rivalId }
        : { type: "trade_distributors", ownId, rivalId, picks: picks(wild(ownId) + wild(rivalId)) };
    }
    case 5:
      // Free discard: allowed only with a full hand, so try it both when it is and when it is not.
      return { type: "discard_hand", id: p.hand.length >= HAND_LIMIT || q() < 0.5 ? fromHand() : anyId() };
    default: {
      const operators = p.active.filter((id) => card(id).type === "operator");
      const opId = operators.length && q() < 0.95 ? pick(operators, q) : anyId();
      const target = () => (rival.active.length && q() < 0.95 ? pick(rival.active, q) : anyId());
      return { type: "use_operator", opId, targetIds: q() < 0.85 ? [target()] : [target(), target()] };
    }
  }
}

/** Pays `price` from whatever is held, largest pile first; short if the bank is short. */
function paymentFor(bank: Record<Color, number>, price: number): Color[] {
  const left = { ...bank };
  const payment: Color[] = [];
  while (payment.length < price) {
    const best = [...COLORS].sort((a, b) => left[b] - left[a])[0] as Color;
    if (left[best] <= 0) break;
    left[best]--;
    payment.push(best);
  }
  return payment;
}

/** The first opening the engine accepts, starting from a seeded guess. */
export function deal(seed: number): GameState {
  let dealt = newGame(seed, Math.floor(createRng(seed).next() * 36));
  for (let id = 0; !dealt.ok && id < 36; id++) dealt = newGame(seed, id);
  if (!dealt.ok) throw new Error("No opening accepted for seed " + seed);
  return dealt.state;
}

/**
 * The first position, in a fixed series of seeded games, where it is your move
 * and `wanted` holds. Lets a test start from a moment that random play reaches
 * only now and then: a forced discard, a full hand, a swap you can afford.
 */
export function findMoment(what: string, wanted: (s: GameState) => boolean): GameState {
  const starts = [
    ...crewPositions(3, 20000).map(({ seed, state }) => ({ seed, state })),
    ...Array.from({ length: 120 }, (_, i) => ({ seed: 21000 + i, state: deal(21000 + i) })),
  ];
  for (const { seed, state: start } of starts) {
    const q = createRng(seed * 31 + 5).next;
    let state = start;
    let rivalSteps = 0;
    for (let step = 0; step < 900 && state.winner === null; step++) {
      if (state.current === 1) {
        const taken = rivalStep(state, rivalSteps++);
        state = taken.state;
        if (taken.done) rivalSteps = 0;
      } else {
        if (wanted(state)) return structuredClone(state);
        const result = apply(state, 0, humanCommand(state, q));
        if (result.ok) state = result.state;
      }
    }
  }
  throw new Error("No seeded game reaches: " + what);
}
