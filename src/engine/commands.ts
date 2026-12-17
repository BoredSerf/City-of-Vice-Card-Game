/**
 * The public game API: every change to a game goes through `newGame` or
 * `apply`. Both are pure — they never modify the state passed in, and a refused
 * command returns an error and no new state.
 */
import { TUTORIAL_CARDS, TUTORIAL_COLORS, card, findCard, isColor } from "./cards.ts";
import type { Color } from "./cards.ts";
import { createRng, shuffle } from "./rng.ts";
import type { Rng } from "./rng.ts";
import * as rules from "./rules.ts";
import { capacity, cashPayout, clone, illegalCount, legalTurn, resourceLimit, total } from "./state.ts";
import type { GameState, OperatorFx, Side } from "./state.ts";

export type Command =
  | { type: "collect_income" }
  | { type: "draw"; payment: Color[]; useDocksBonus?: boolean }
  | { type: "discard_draw_choice"; id: number }
  | { type: "discard_hand"; id: number }
  | { type: "cash_pending_legit"; id: number; color: Color; extraColor?: Color }
  | { type: "activate"; id: number; picks?: Color[] }
  | { type: "cash"; id: number; color: Color; extraColor?: Color }
  | { type: "trade"; from: Color; to: Color }
  | { type: "trade_distributors"; ownId: number; rivalId: number; picks?: Color[] }
  | { type: "use_operator"; opId: number; targetIds: number[]; picks?: Color[] }
  | { type: "trim"; color: Color }
  | { type: "end_turn" };

export type Result = { ok: true; state: GameState; fx?: OperatorFx } | { ok: false; error: string };

/** Starts a game from a seed. The same seed and opening always deal the same game. */
export function newGame(seed: number, openingId: number): Result {
  if (findCard(openingId)?.type !== "illegal")
    return { ok: false, error: "Choose a distributor to open with." };
  const rng = createRng(seed);
  const state = rules.newState(rng.next, openingId);
  state.rngState = rng.state;
  return { ok: true, state };
}

/** Deal random starters and a hand with a distributor of each tutorial color. */
export function newTutorial(seed: number): GameState {
  const rng = createRng(seed);
  const state = rules.newState(rng.next);
  const deck = shuffle(
    TUTORIAL_CARDS.map((c) => c.id),
    rng.next,
  );
  const take = (matches: (id: number) => boolean): number => {
    const index = deck.findIndex(matches);
    if (index < 0) throw new Error("Tutorial deck is missing a starter card.");
    return deck.splice(index, 1)[0]!;
  };
  const opening = take((id) => card(id).type === "illegal");
  const startingColor = card(opening).color;
  const rivalOpening = take((id) => card(id).type === "illegal" && card(id).color === startingColor);
  state.tutorial = true;
  state.players[0].active = [opening];
  state.players[1].active = [rivalOpening];
  for (const p of state.players)
    p.hand = TUTORIAL_COLORS.map((color) =>
      take((id) => card(id).type === "illegal" && card(id).color === color),
    );
  // Two different same-color cards make the cash-and-activate lesson always payable.
  const cashId = state.players[0].hand.find((id) => card(id).color !== card(opening).color)!;
  const activateId = take((id) => card(id).type === "illegal" && card(id).color === card(cashId).color);
  deck.push(activateId);
  // Give the player a Hitman and a legit business whose real costs fit turn three.
  const operatorColor = startingColor === "White" ? card(cashId).color : startingColor;
  const operatorId = take((id) => card(id).ability === "kill" && card(id).color === operatorColor);
  const legitId = take((id) => card(id).type === "legit" && card(id).color === startingColor);
  state.players[0].hand.push(operatorId, legitId);
  state.tutorialLesson = { cashId, activateId, operatorId, targetId: rivalOpening, legitId };
  state.deck = deck;
  state.rngState = rng.state;
  return state;
}

function run(s: GameState, who: Side, cmd: Command, rng: Rng): string | null {
  const p = s.players[who];
  const allowed = (color: unknown) => (TUTORIAL_COLORS as readonly unknown[]).includes(color);
  if (
    s.tutorial &&
    ((cmd.type === "trade" && (!allowed(cmd.from) || !allowed(cmd.to))) ||
      ((cmd.type === "cash" || cmd.type === "cash_pending_legit") &&
        (!allowed(cmd.color) || (cmd.extraColor !== undefined && !allowed(cmd.extraColor)))))
  )
    return "Tutorial uses only Leaf, Crystal and Powder.";
  switch (cmd.type) {
    case "collect_income":
      // Only the opening turn collects by hand; later turns collect on hand-off.
      if (s.winner !== null || s.current !== who || s.phase !== "ready")
        return "Income has already been collected.";
      rules.startTurn(s, who, rng);
      return null;
    case "draw":
      if (legalTurn(s, who) && p.hand.length >= rules.HAND_LIMIT)
        return "Hand full: activate, cash, or discard a card.";
      return rules.drawCard(s, who, cmd.payment, cmd.useDocksBonus === true, rng);
    case "discard_draw_choice":
      return rules.discardDrawChoice(s, who, cmd.id);
    case "discard_hand":
      return rules.discardFromHand(s, who, cmd.id);
    case "cash_pending_legit": {
      // The prototype refused this at the resource limit and offered no other
      // move, leaving the player stuck. The human cashes anyway, then trims.
      const c = findCard(cmd.id);
      const boosted = c !== undefined && cashPayout(p, c) === 2;
      const error = rules.cashPendingLegit(s, who, cmd.id, cmd.color, who === 0 || boosted, cmd.extraColor);
      if (error === null && who === 1 && boosted) rules.trimAI(p);
      return error;
    }
    case "activate":
      return rules.activateCard(s, who, cmd.id, cmd.picks);
    case "cash":
      return rules.cashCard(s, who, cmd.id, cmd.color, cmd.extraColor);
    case "trade":
      return rules.tradeResources(s, who, cmd.from, cmd.to);
    case "trade_distributors":
      return rules.tradeDistributors(s, who, cmd.ownId, cmd.rivalId, cmd.picks);
    case "use_operator": {
      const op = findCard(cmd.opId);
      const noRoom = illegalCount(p) >= capacity(p) && p.hand.length >= 7;
      if (legalTurn(s, who) && op?.ability === "buy" && p.active.includes(op.id) && noRoom)
        return "Your hand and distributor slots are full.";
      return rules.useOperator(s, who, cmd.opId, cmd.targetIds, cmd.picks);
    }
    case "trim":
      if (s.winner !== null || s.current !== who || s.phase !== "trim") return "There is nothing to discard.";
      if (!isColor(cmd.color) || p.res[cmd.color] <= 0) return "Choose a resource you hold.";
      p.res[cmd.color]--;
      if (total(p.res) <= resourceLimit(p)) s.phase = "play";
      return null;
    case "end_turn":
      if (who === 0) {
        if (!legalTurn(s, who)) return "Finish the current step first.";
        rules.startTurn(s, 1, rng);
        return null;
      }
      // The rival hands back whenever it has nothing more to do.
      if (s.winner !== null || s.current !== 1) return "It is not the rival's turn.";
      s.turn++;
      rules.startTurn(s, 0, rng);
      return null;
    default:
      return "Unknown command.";
  }
}

/**
 * Applies one command for `who`. Ending a turn also collects the next
 * player's income (decision PD-002).
 */
export function apply(state: GameState, who: Side, cmd: Command): Result {
  const s = clone(state);
  const rng = createRng(s.rngState);
  const error = run(s, who, cmd, rng.next);
  if (error !== null) return { ok: false, error };
  s.rngState = rng.state;
  if (who === 0 && cmd.type === "use_operator" && s.tutorialLesson?.operatorId === cmd.opId)
    s.tutorialLesson.operatorUsed = true;
  // After the forced cash above the human can hold excess resources;
  // that becomes an ordinary trim instead of a frozen turn.
  const human = s.players[0];
  if (
    who === 0 &&
    s.winner === null &&
    s.current === 0 &&
    s.phase === "play" &&
    total(human.res) > resourceLimit(human)
  )
    s.phase = "trim";
  const fx = s.pendingOperatorFX;
  delete s.pendingOperatorFX;
  return fx ? { ok: true, state: s, fx } : { ok: true, state: s };
}

/** Cards a Ruffian would send back when it targets `targetId`. */
export function crewmatesInPlay(s: GameState, owner: Side, targetId: number): number[] {
  const target = card(targetId);
  return [
    targetId,
    ...s.players[owner].active.filter(
      (id) => id !== targetId && card(id).type === "illegal" && card(id).crew === target.crew,
    ),
  ];
}
