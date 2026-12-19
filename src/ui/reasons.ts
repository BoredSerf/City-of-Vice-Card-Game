/**
 * Why a control is unavailable, and what the player should do next. Pure
 * functions of the game, from the human player's side; "" means "available".
 * The engine still validates every command — these only explain.
 */
import {
  COLORS,
  HAND_LIMIT,
  RUST_BELT,
  capacity,
  card,
  hasCrewBonus,
  illegalCount,
  income,
  legalTurn,
  legitCount,
  operatorCost,
  operatorTargetLimit,
  stealCapacity,
  operatorCount,
  operatorLimit,
  resourceLimit,
  total,
  tradeRate,
  activationCost,
} from "../engine/index.ts";
import type { Bank, Card, CostColor, GameState } from "../engine/index.ts";
import { costText } from "./html.ts";

const you = (game: GameState) => game.players[0];
const rival = (game: GameState) => game.players[1];

export function gateReason(game: GameState): string {
  if (game.winner !== null) return "Game finished";
  if (game.current === 1) return "Wait for the rival";
  if (game.phase === "ready") return "Collect income first";
  if (game.phase === "trim") return "Keep " + resourceLimit(you(game)) + " resources first";
  if (game.phase === "legit_cash") return "Cash an inactive legit business first";
  return "";
}

export function missingPayment(p: { res: Readonly<Bank> }, cost: readonly CostColor[]): string {
  const bank = { ...p.res };
  const missing: CostColor[] = [];
  for (const c of cost) {
    if (c === "Any") continue;
    if (bank[c] > 0) bank[c]--;
    else missing.push(c);
  }
  const any = Math.max(0, cost.filter((c) => c === "Any").length - total(bank));
  for (let i = 0; i < any; i++) missing.push("Any");
  return missing.length ? "Need " + costText(missing) : "";
}

export function activationReason(game: GameState, c: Card): string {
  const p = you(game);
  return (
    gateReason(game) ||
    (c.type === "operator" && operatorCount(p) >= operatorLimit(p)
      ? "Use an operator first (" + operatorCount(p) + "/" + operatorLimit(p) + " active)"
      : c.type === "legit" && legitCount(p) >= 3
        ? "Legit business limit reached (3/3)"
        : c.type === "illegal" && illegalCount(p) >= capacity(p)
          ? "Need a legit business for more slots"
          : missingPayment(p, activationCost(c, p)))
  );
}

export function cashReason(game: GameState, _c: Card): string {
  const p = you(game);
  const limit = resourceLimit(p);
  return (
    gateReason(game) || (total(p.res) >= limit ? "Spend a resource first (" + limit + "/" + limit + ")" : "")
  );
}

export function discardReason(game: GameState): string {
  return (
    gateReason(game) ||
    (game.phase === "draw_discard" ? "Choose one of the two drawn cards first" : "") ||
    (tutorialHint(game) ? "Finish the guided moves first" : "") ||
    (you(game).hand.length < HAND_LIMIT ? "You can only discard when your hand is full" : "")
  );
}

export function drawReason(game: GameState): string {
  const p = you(game);
  return (
    gateReason(game) ||
    (p.hand.length >= HAND_LIMIT
      ? "Hand full: activate, cash, or discard"
      : !game.deck.length && !game.discard.length
        ? "No cards left to draw"
        : missingPayment(p, Array<CostColor>(p.drawPrice).fill("Any")))
  );
}

/** Stockpile taps cannot skip a guided move or a mandatory choice. */
export function stockpileTradeAllowed(game: GameState): boolean {
  return legalTurn(game, 0) && !tutorialHint(game);
}

export function tradeReason(game: GameState): string {
  const p = you(game);
  const rate = tradeRate(p);
  return (
    gateReason(game) ||
    (!COLORS.some((c) => p.res[c] >= rate) ? "Need " + rate + " resources of the same color" : "")
  );
}

export function swapReason(game: GameState): string {
  const p = you(game);
  const a = rival(game);
  const hasDistributor = (ids: readonly number[]) => ids.some((id) => card(id).type === "illegal");
  return (
    gateReason(game) ||
    (!hasCrewBonus(p, RUST_BELT)
      ? "Complete " + RUST_BELT + " first"
      : p.tradedDistributors
        ? "Already traded this turn"
        : !hasDistributor(p.active) || !hasDistributor(a.active)
          ? "Both sides need an active distributor"
          : "")
  );
}

export function operatorSelectionReason(
  game: GameState,
  op: Card,
  targets: readonly (Card | undefined)[],
): string {
  const p = you(game);
  const a = rival(game);
  const gate = gateReason(game);
  if (gate) return gate;
  if (!p.active.includes(op.id)) return "Activate this operator first";
  if (targets.length < 1 || targets.length > operatorTargetLimit(p, op))
    return "Choose a valid number of targets";
  if (new Set(targets).size !== targets.length) return "Choose different targets";
  const eligible = targets.filter(
    (target): target is Card => !!target && target.type === "illegal" && a.active.includes(target.id),
  );
  if (eligible.length !== targets.length) return "Choose an active rival distributor";
  if (op.ability === "buy" && stealCapacity(p) < eligible.length)
    return stealCapacity(p) === 0
      ? "Your hand and distributor slots are full"
      : "Make room for both distributors first";
  return missingPayment(
    p,
    eligible.flatMap((target) => operatorCost(op, target)),
  );
}

export const operatorReason = (game: GameState, op: Card, target: Card | undefined): string =>
  operatorSelectionReason(game, op, [target]);

export function operatorAvailability(game: GameState, op: Card): string {
  const gate = gateReason(game);
  if (gate) return gate;
  const targets = rival(game)
    .active.map(card)
    .filter((c) => c.type === "illegal");
  if (!targets.length) return "No rival distributors to target";
  const affordable = targets.filter((c) => !operatorReason(game, op, c)).length;
  return (
    targets.length +
    " eligible target" +
    (targets.length === 1 ? "" : "s") +
    " · " +
    affordable +
    " affordable"
  );
}

/** Tutorial instructions follow real moves, including using an operator and buying a legit business. */
export function tutorialHint(
  game: GameState,
): "collect" | "activate" | "end" | "draw" | "cash" | "third" | "next-turn" | "hire" | "use" | "buy" | null {
  if (!game.tutorial || game.current !== 0 || game.winner !== null) return null;
  if (game.phase === "ready") return "collect";
  if (game.phase !== "play") return null;
  if (game.turn === 1) return illegalCount(you(game)) < 2 ? "activate" : "end";
  if (game.turn === 2) {
    const p = you(game);
    if (p.drawPrice === 1) return "draw";
    const lesson = game.tutorialLesson;
    if (lesson && p.hand.includes(lesson.cashId)) return "cash";
    if (lesson && p.hand.includes(lesson.activateId)) return "third";
    return "next-turn";
  }
  const lesson = game.tutorialLesson;
  if (lesson && !you(game).active.includes(lesson.legitId)) {
    if (lesson.operatorUsed) return "buy";
    return you(game).active.includes(lesson.operatorId) ? "use" : "hire";
  }
  return null;
}

/** Heading and help line for the "your next step" guide. */
export function guidance(game: GameState): [heading: string, help: string] {
  const p = you(game);
  switch (tutorialHint(game)) {
    case "collect":
      return ["1 · Collect income", "Your starting business produces one resource. Tap Collect income."];
    case "activate":
      return [
        "2 · Activate a distributor",
        "Use the resource you just collected to activate the highlighted card.",
      ];
    case "end":
      return ["3 · End your turn", "Your new business is open. Tap End turn and watch what the rival does."];
    case "draw":
      return ["4 · Draw a card", "Spend one resource to add the top card of the deck to your hand."];
    case "cash":
      return [
        "5 · Cash a distributor",
        "Discard the highlighted distributor to gain one resource of its color.",
      ];
    case "third":
      return [
        "6 · Open your third business",
        "Spend the resource you just gained to activate the highlighted distributor.",
      ];
    case "next-turn":
      return [
        "7 · End your turn",
        "Next turn, your three distributors will fund an operator and a legit business.",
      ];
    case "hire":
      return [
        "8 · Activate an operator",
        "Pay the Hitman’s activation cost. Then you can send him after a rival distributor.",
      ];
    case "use":
      return [
        "9 · Use the operator",
        "Choose the highlighted rival distributor and pay its cost to remove it. The Hitman is single-use.",
      ];
    case "buy":
      return [
        "10 · Buy a legit business",
        "Pay the card’s cost to open three more distributor slots. The legit business itself doesn’t count toward six.",
      ];
  }
  if (game.winner !== null)
    return ["Game over", game.winner === 0 ? "The city is yours." : "The rival takes the city."];
  if (game.current === 1)
    return ["Rival’s turn", "Watch the actions below. Your next turn begins when the rival finishes."];
  if (game.phase === "ready") {
    const made = total(income(p));
    return [
      "Collect your income",
      "Your businesses earn " + made + " resource" + (made === 1 ? "" : "s") + ".",
    ];
  }
  if (game.phase === "trim") {
    const excess = total(p.res) - resourceLimit(p);
    return [
      "Keep " + resourceLimit(p) + " resources",
      "Discard " + excess + " excess resource" + (excess === 1 ? "" : "s") + " before taking actions.",
    ];
  }
  if (game.phase === "legit_cash")
    return [
      "Choose a legit business to cash",
      "You may possess only three legit businesses between your hand and active empire.",
    ];
  const affordable = p.hand.filter((id) => !activationReason(game, card(id))).length;
  if (affordable)
    return [
      "Your move",
      affordable +
        " card" +
        (affordable === 1 ? " is" : "s are") +
        " ready to activate. You can keep drawing, cashing and acting until you end your turn.",
    ];
  if (p.hand.length >= HAND_LIMIT)
    return ["Your hand is full", "Cash a card or activate one to open a space before drawing again."];
  if (illegalCount(p) >= capacity(p))
    return [
      "Your distributor slots are full",
      "Activate a legit business to open three more slots. You can still draw, cash and use operators.",
    ];
  if (!total(p.res) && p.hand.length)
    return [
      "Put your hand to work",
      "Cash an unactivated card for a resource, then activate a card or pay for a draw.",
    ];
  return ["Your move", "Draw cards, activate businesses or use an operator. End your turn when you’re done."];
}
