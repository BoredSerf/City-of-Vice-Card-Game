import {
  HAND_LIMIT,
  RUST_BELT,
  activationCost,
  afford,
  apply,
  card,
  hasCrewBonus,
  runRivalTurn,
  total,
} from "../../src/engine/index.ts";
import type { GameState } from "../../src/engine/index.ts";
import { findMoment } from "./play.ts";

/**
 * Saved games at one particular moment each, so the screens for the less common
 * rules can be recorded: forced choices, the free discard, the
 * crew abilities you have to choose to use, undead portraits, and both endings.
 */
const you = (s: GameState) => s.players[0];
const rival = (s: GameState) => s.players[1];
const yourMove = (s: GameState) => s.phase === "play" && s.current === 0;
const distributors = (ids: readonly number[]) => ids.filter((id) => card(id).type === "illegal");
const has = (ids: readonly number[], type: string) => ids.some((id) => card(id).type === type);

/** A card you could activate right now, with no colour to choose, that wins the game. */
function winningCard(s: GameState): number | undefined {
  if (!yourMove(s)) return undefined;
  return you(s).hand.find((id) => {
    if (activationCost(card(id), you(s)).includes("Any")) return false;
    const result = apply(s, 0, { type: "activate", id });
    return result.ok && result.state.winner === 0;
  });
}

/** A legit business in hand that can be cashed for two resources right now. */
const doubleCash = (s: GameState): number | undefined =>
  you(s).hand.find(
    (id) =>
      card(id).type === "legit" && apply(s, 0, { type: "cash", id, color: "Green", extraColor: "Blue" }).ok,
  );

/** An operator you have in play and a rival card it can be used on right now. */
function operatorUse(s: GameState): [number, number] | undefined {
  if (!yourMove(s)) return undefined;
  for (const opId of you(s).active.filter((id) => card(id).type === "operator"))
    for (const targetId of rival(s).active)
      if (apply(s, 0, { type: "use_operator", opId, targetIds: [targetId] }).ok) return [opId, targetId];
  return undefined;
}

function rivalWinsNext(s: GameState): boolean {
  if (!yourMove(s)) return false;
  const passed = apply(s, 0, { type: "end_turn" });
  return passed.ok && passed.state.winner === null && runRivalTurn(passed.state).winner === 1;
}

const press = (...actions: string[]) => actions.map((action) => `[data-action="${action}"]`);
const inHand = (s: GameState, type: string) => you(s).hand.find((id) => card(id).type === type);

export interface Moment {
  name: string;
  wanted: (s: GameState) => boolean;
  /** Controls to use, in order, once the saved game is resumed. */
  then?: (s: GameState) => string[];
}

export const MOMENTS: Moment[] = [
  {
    name: "choosing which of two drawn cards to discard",
    wanted: (s) => s.phase === "draw_discard" && s.current === 0,
    then: () => press("draw-discard"),
  },
  {
    name: "a legit business must be cashed",
    wanted: (s) => s.phase === "legit_cash" && s.current === 0,
    then: () => press("legit-cash-confirm"),
  },
  {
    name: "over the resource limit",
    wanted: (s) => s.phase === "trim" && s.current === 0,
    then: () => press("trim"),
  },
  {
    name: "a full hand",
    wanted: (s) => yourMove(s) && you(s).hand.length >= HAND_LIMIT,
    then: () => press("discard", "discard-confirm"),
  },
  { name: "cards that lost their slot", wanted: (s) => yourMove(s) && you(s).suspended.length > 0 },
  {
    name: "an operator with a target",
    wanted: (s) => s.turn > 4 && operatorUse(s) !== undefined,
    then: (s) => {
      const [opId, targetId] = operatorUse(s) as [number, number];
      return [
        `[data-action="operator"][data-id="${opId}"]`,
        `[data-action="target"][data-id="${targetId}"]`,
        ...press("operator-confirm", "operator-ok"),
      ];
    },
  },
  {
    name: "undead distributors on the board",
    wanted: (s) =>
      yourMove(s) && (s.zombieIds ?? []).some((id) => s.players.some((p) => p.active.includes(id))),
  },
  {
    name: "The Rust Belt with a swap you can pay for",
    wanted: (s) =>
      yourMove(s) &&
      hasCrewBonus(you(s), RUST_BELT) &&
      !you(s).tradedDistributors &&
      distributors(you(s).active).some((own) =>
        distributors(rival(s).active).some((theirs) =>
          afford(you(s), [...card(own).cost, ...card(theirs).cost]),
        ),
      ),
    then: () => press("swap", "swap-own", "swap-confirm"),
  },
  {
    name: "The Docks with a draw you can pay for",
    wanted: (s) =>
      yourMove(s) &&
      hasCrewBonus(you(s), "The Docks") &&
      total(you(s).res) >= you(s).drawPrice &&
      s.deck.length > 2,
    then: () => press("draw", "docks-toggle", "docks-toggle", "draw-confirm", "draw-discard"),
  },
  {
    name: "Club Circuit with a legit business to cash",
    wanted: (s) => yourMove(s) && hasCrewBonus(you(s), "Club Circuit") && doubleCash(s) !== undefined,
    then: (s) => [
      `[data-action="cash"][data-id="${doubleCash(s)}"]`,
      "select[data-cash-choice]",
      ...press("cash-confirm"),
    ],
  },
  {
    name: "The Burbs with an operator to activate",
    wanted: (s) => yourMove(s) && hasCrewBonus(you(s), "The Burbs") && has(you(s).hand, "operator"),
    then: (s) => [`[data-action="activate"][data-id="${inHand(s, "operator")}"]`],
  },
  { name: "the rival wins on its next turn", wanted: rivalWinsNext, then: () => press("end") },
  {
    name: "one activation from winning",
    wanted: (s) => winningCard(s) !== undefined,
    then: (s) => [`[data-action="activate"][data-id="${winningCard(s)}"]`],
  },
];

const found = new Map<string, GameState>();
/** The saved game for a moment; the same one every time. */
export function momentState(moment: Moment): GameState {
  let state = found.get(moment.name);
  if (!state) found.set(moment.name, (state = findMoment(moment.name, moment.wanted)));
  return structuredClone(state);
}
