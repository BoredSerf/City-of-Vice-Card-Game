/**
 * The rules, ported function-for-function from the approved prototype
 * (commit 4ccb197). These functions mutate the state they are given and return
 * an error message when an action is refused, or null on success.
 *
 * They are the internal layer: `apply` in commands.ts clones the state first,
 * so callers of the public API never see a partial change. Tests compare this
 * file against the prototype where the approved rules have not changed.
 */
import {
  CARDS,
  COLORS,
  CREW_BONUSES,
  CREW_NAMES,
  RUST_BELT,
  card,
  findCard,
  isColor,
  resourceName,
} from "./cards.ts";
import type { Card, Color, CostColor } from "./cards.ts";
import { shuffle } from "./rng.ts";
import type { Rng } from "./rng.ts";
import {
  STATE_VERSION,
  LEGIT_BUSINESSES_TO_WIN,
  activationCost,
  afford,
  capacity,
  cashPayout,
  complete,
  emptyBank,
  foe,
  hasCrewBonus,
  illegalCount,
  income,
  legalTurn,
  legitCount,
  legitPossessionCount,
  operatorCost,
  operatorCount,
  operatorLimit,
  resolveCost,
  resourceLimit,
  total,
  tradeRate,
  victoryProgress,
  victoryTarget,
} from "./state.ts";
import type { GameState, PlayerState, Side } from "./state.ts";

const LOG_LIMIT = 45;
export const HAND_LIMIT = 7;

export function record(s: GameState, msg: string): void {
  s.logs.unshift({ turn: s.turn, side: s.current, msg });
  s.logs = s.logs.slice(0, LOG_LIMIT);
}

function pay(p: PlayerState, cost: readonly CostColor[], picks?: readonly CostColor[]): void {
  for (const color of resolveCost(p, cost, picks) ?? []) p.res[color]--;
}

function removeFrom(list: number[], id: number): void {
  const index = list.indexOf(id);
  if (index >= 0) list.splice(index, 1);
}

function drawTop(s: GameState): number {
  const id = s.deck.pop();
  if (id === undefined) throw new Error("Draw pile is empty");
  return id;
}

/**
 * Deals a new game. With a valid opening distributor the rival receives a
 * random distributor of a different crew and color; otherwise each side starts
 * with the first distributor in the deck (kept for parity tests — the public
 * `newGame` rejects an invalid opening instead).
 */
export function newState(rng: Rng, openingId: number | null = null): GameState {
  const player = (): PlayerState => ({ res: emptyBank(), active: [], hand: [], drawPrice: 1, suspended: [] });
  const deck = shuffle(
    CARDS.map((c) => c.id),
    rng,
  );
  const s: GameState = {
    version: STATE_VERSION,
    turn: 1,
    current: 0,
    phase: "ready",
    winner: null,
    players: [player(), player()],
    deck,
    discard: [],
    logs: [],
    rngState: 0,
  };
  const opening = openingId === null ? undefined : findCard(openingId);
  if (opening?.type === "illegal") {
    removeFrom(deck, opening.id);
    s.players[0].active.push(opening.id);
    const options = deck.filter((id) => {
      const c = card(id);
      return c.type === "illegal" && c.crew !== opening.crew && c.color !== opening.color;
    });
    const rivalId = options[Math.floor(rng() * options.length)] as number;
    removeFrom(deck, rivalId);
    s.players[1].active.push(rivalId);
    record(s, "You choose " + opening.name + " as your opening business.");
    s.current = 1;
    record(s, "Rival chooses " + card(rivalId).name + " as its opening business.");
    s.current = 0;
  } else {
    for (const p of s.players) {
      const index = deck.findIndex((id) => card(id).type === "illegal");
      p.active.push(...deck.splice(index, 1));
    }
  }
  for (let round = 0; round < 3; round++) for (const p of s.players) p.hand.push(drawTop(s));
  return s;
}

export function checkWin(s: GameState): boolean {
  if (s.winner !== null) return true;
  for (const loser of [0, 1] as const)
    if (illegalCount(s.players[loser]) === 0) {
      s.winner = foe(loser);
      s.winReason = "elimination";
      s.phase = "over";
      record(
        s,
        (loser === 0 ? "You have" : "The rival has") +
          " no active distributors. " +
          (s.winner === 0 ? "You win." : "Rival wins."),
      );
      return true;
    }
  for (const who of [0, 1] as const)
    if (
      victoryProgress(s, s.players[who]) >= victoryTarget(s) &&
      (s.tutorial || legitCount(s.players[who]) >= LEGIT_BUSINESSES_TO_WIN)
    ) {
      s.winner = who;
      s.winReason = "expansion";
      s.phase = "over";
      record(
        s,
        (who === 0 ? "You win" : "Rival wins") +
          (s.tutorial
            ? " with " + victoryTarget(s) + " active distributors."
            : " with 12 active businesses."),
      );
      return true;
    }
  return false;
}

/** Achievement ids earned by a human win in this final state. */
export function earnedVictoryAchievements(s: GameState, winStreak: number): string[] {
  if (s.winner !== 0) return [];
  const earned: string[] = [];
  if (s.winReason === "elimination") earned.push("brutal");
  if (winStreak >= 10) earned.push("streak-10");
  for (const crew of CREW_NAMES) if (complete(s.players[0], crew)) earned.push("crew-" + crew);
  for (const color of COLORS) {
    const all = CARDS.filter((c) => c.type !== "operator" && c.color === color);
    if (all.every((c) => s.players[0].active.includes(c.id))) earned.push("monopoly-" + color);
  }
  return earned;
}

/** Returns a card to its owner's hand, or discards it when the hand is full. */
export function returnToHand(s: GameState, who: Side, id: number): boolean {
  const p = s.players[who];
  if (p.hand.length < HAND_LIMIT) {
    p.hand.push(id);
    return true;
  }
  s.discard.push(id);
  p.suspended = p.suspended.filter((x) => x !== id);
  record(s, card(id).name + " is discarded: hand limit of 7.");
  return false;
}

export function enforceOperatorLimit(s: GameState): boolean {
  let adjusted = false;
  for (const who of [0, 1] as const) {
    const p = s.players[who];
    const extras = p.active.filter((id) => card(id).type === "operator").slice(operatorLimit(p));
    for (const id of extras) {
      removeFrom(p.active, id);
      const kept = returnToHand(s, who, id);
      record(
        s,
        card(id).name + (kept ? " returns to hand" : " is discarded") + ": active operator limit reached.",
      );
      adjusted = true;
    }
  }
  return adjusted;
}

/** Distributors beyond capacity go inactive, newest first, and wait in hand. */
export function enforceCapacity(s: GameState, who: Side): void {
  const p = s.players[who];
  while (illegalCount(p) > capacity(p)) {
    const id = [...p.active].reverse().find((x) => card(x).type === "illegal") as number;
    removeFrom(p.active, id);
    if (returnToHand(s, who, id)) p.suspended.push(id);
    record(s, card(id).name + " goes inactive: legitimate-business capacity lost.");
  }
}

/** The rival discards excess resources automatically, keeping colors its hand can use. */
export function trimAI(p: PlayerState): void {
  while (total(p.res) > resourceLimit(p)) {
    const useful = (color: Color) => p.hand.filter((id) => card(id).color === color).length;
    const weight = (color: Color) => p.res[color] - Math.min(useful(color), 2) * 0.35;
    const colors = [...COLORS].sort((a, b) => weight(b) - weight(a));
    p.res[colors[0] as Color]--;
  }
}

/** Begins `who`'s turn: income, crew bonuses, then any forced decision. */
export function startTurn(s: GameState, who: Side, _rng: Rng): void {
  if (s.winner !== null || checkWin(s)) return;
  s.current = who;
  s.phase = "play";
  const p = s.players[who];
  p.drawPrice = 1;
  const made = income(p);
  for (const c of COLORS) p.res[c] += made[c];
  record(s, (who === 0 ? "You collect " : "Rival collects ") + total(made) + " resources.");
  if (hasCrewBonus(p, "Night Shift")) {
    const color = [...COLORS].sort((a, b) => p.res[a] - p.res[b])[0] as Color;
    p.res[color]++;
    record(
      s,
      (who === 0 ? "You gain " : "Rival gains ") + "1 bonus " + resourceName(color) + " from Night Shift.",
    );
  }
  p.tradedDistributors = false;
  if (who === 1) {
    trimAI(p);
    s.phase = "play";
  } else if (total(p.res) > resourceLimit(p)) s.phase = "trim";
}

/** Reveal a killed character once the player can actually see the card come back. */
function revealZombie(s: GameState, id: number): void {
  if (!s.concealedZombieIds?.includes(id)) return;
  removeFrom(s.concealedZombieIds, id);
  if (!s.concealedZombieIds.length) delete s.concealedZombieIds;
}

export function drawCard(
  s: GameState,
  who: Side,
  payment: readonly CostColor[],
  useDocksBonus: boolean,
  rng: Rng,
): string | null {
  if (!legalTurn(s, who)) return "Finish the current step first.";
  const p = s.players[who];
  const drawCount = useDocksBonus && hasCrewBonus(p, "The Docks") ? 2 : 1;
  if (p.hand.length + drawCount > 8) return "You need room to draw before choosing a discard.";
  if (s.deck.length + s.discard.length < drawCount) return "Not enough cards remain to draw.";
  if (payment.length !== p.drawPrice || !afford(p, payment))
    return "Choose exactly " + p.drawPrice + " resources you own.";
  pay(p, payment);
  const ids: number[] = [];
  for (let i = 0; i < drawCount; i++) {
    if (!s.deck.length) {
      s.deck = shuffle(s.discard.splice(0), rng);
      record(s, "The discarded cards are shuffled back into the deck.");
    }
    const id = drawTop(s);
    p.hand.push(id);
    if (who === 0) revealZombie(s, id);
    ids.push(id);
  }
  record(
    s,
    (who === 0
      ? "You draw " + ids.map((id) => card(id).name).join(" and ")
      : "Rival draws " + drawCount + " card" + (drawCount === 1 ? "" : "s")) +
      " for " +
      p.drawPrice +
      ".",
  );
  p.drawPrice++;
  if (drawCount === 2) {
    s.phase = "draw_discard";
    s.pendingDrawDiscard = { who, ids };
    record(s, (who === 0 ? "You must" : "Rival must") + " discard one of the two cards.");
    return null;
  }
  const id = ids[0] as number;
  if (card(id).type === "legit" && legitPossessionCount(p) > 3) {
    s.phase = "legit_cash";
    s.pendingLegitCash = { who, drawnId: id };
    record(s, (who === 0 ? "You must" : "Rival must") + " cash an inactive legit business.");
  }
  return null;
}

export function discardDrawChoice(s: GameState, who: Side, id: number): string | null {
  const pending = s.pendingDrawDiscard;
  const p = s.players[who];
  if (
    s.phase !== "draw_discard" ||
    !pending ||
    pending.who !== who ||
    !pending.ids.includes(id) ||
    !p.hand.includes(id)
  )
    return "Discard one of the two cards you just drew.";
  removeFrom(p.hand, id);
  s.discard.push(id);
  delete s.pendingDrawDiscard;
  s.phase = "play";
  record(s, (who === 0 ? "You discard " : "Rival discards ") + card(id).name + ".");
  const kept = pending.ids.find((x) => x !== id) as number;
  if (card(kept).type === "legit" && legitPossessionCount(p) > 3) {
    s.phase = "legit_cash";
    s.pendingLegitCash = { who, drawnId: kept };
  }
  return null;
}

export function cashPendingLegit(
  s: GameState,
  who: Side,
  id: number,
  color: Color,
  allowOverLimit = false,
  extraColor?: Color,
): string | null {
  const pending = s.pendingLegitCash;
  const p = s.players[who];
  const c = findCard(id);
  if (s.winner !== null || s.current !== who || s.phase !== "legit_cash" || pending?.who !== who)
    return "Choose a pending legit business to cash.";
  if (!c || c.type !== "legit" || !p.hand.includes(id)) return "Choose an inactive legit business.";
  if (!isColor(color)) return "Choose a valid resource type.";
  const reward = cashReward(p, c, color, extraColor);
  if (!reward) return "Choose the required number of resource types.";
  if (!allowOverLimit && total(p.res) + reward.length > resourceLimit(p))
    return "Spend a resource first; your resource limit is " + resourceLimit(p) + ".";
  removeFrom(p.hand, id);
  p.suspended = p.suspended.filter((x) => x !== id);
  s.discard.push(id);
  for (const choice of reward) p.res[choice]++;
  delete s.pendingLegitCash;
  s.phase = "play";
  record(
    s,
    (who === 0 ? "You cash " : "Rival cashes ") +
      c.name +
      " for " +
      cashRewardText(reward) +
      " to stay within the 3-legit limit.",
  );
  return null;
}

export function activateCard(
  s: GameState,
  who: Side,
  id: number,
  picks?: readonly CostColor[],
): string | null {
  if (!legalTurn(s, who)) return "Finish the current step first.";
  const p = s.players[who];
  const c = findCard(id);
  if (!c || !p.hand.includes(id)) return "Card is not in your hand.";
  if (c.type === "operator" && operatorCount(p) >= operatorLimit(p))
    return (
      "You may control at most " + operatorLimit(p) + " active operators. Use one before activating another."
    );
  if (c.type === "legit" && legitCount(p) >= 3) return "You may control at most 3 legitimate businesses.";
  if (c.type === "illegal" && illegalCount(p) >= capacity(p))
    return "Activate a legitimate business to open 3 more illegal slots.";
  const cost = activationCost(c, p);
  if (resolveCost(p, cost, picks) === null)
    return "Need " + cost.map(resourceName).join(" + ") + " to activate " + c.name + ".";
  pay(p, cost, picks);
  removeFrom(p.hand, id);
  p.suspended = p.suspended.filter((x) => x !== id);
  p.active.push(id);
  revealZombie(s, id);
  record(s, (who === 0 ? "You activate " : "Rival activates ") + c.name + ".");
  if (c.type !== "operator" && complete(p, c.crew)) record(s, c.crew + " complete! " + CREW_BONUSES[c.crew]);
  checkWin(s);
  return null;
}

function cashReward(p: PlayerState, c: Card, color: Color, extraColor?: Color): Color[] | null {
  if (cashPayout(p, c) === 2) return isColor(extraColor) ? [color, extraColor] : null;
  return extraColor === undefined ? [color] : null;
}

function cashRewardText(reward: readonly Color[]): string {
  if (reward.length === 2 && reward[0] === reward[1]) return "2 " + resourceName(reward[0]!);
  return reward.map((choice) => "1 " + resourceName(choice)).join(" + ");
}

export function cashCard(
  s: GameState,
  who: Side,
  id: number,
  color: Color,
  extraColor?: Color,
): string | null {
  if (!legalTurn(s, who)) return "Finish the current step first.";
  const p = s.players[who];
  const c = findCard(id);
  if (!c || !p.hand.includes(id)) return "Card is not in your hand.";
  if (!isColor(color) || (c.type !== "legit" && c.color !== color)) return "Choose a valid resource type.";
  const reward = cashReward(p, c, color, extraColor);
  if (!reward) return "Choose the required number of resource types.";
  if (total(p.res) + reward.length > resourceLimit(p))
    return "Spend a resource first; your resource limit is " + resourceLimit(p) + ".";
  removeFrom(p.hand, id);
  p.suspended = p.suspended.filter((x) => x !== id);
  s.discard.push(id);
  for (const choice of reward) p.res[choice]++;
  record(s, (who === 0 ? "You cash " : "Rival cashes ") + c.name + " for " + cashRewardText(reward) + ".");
  return null;
}

/** Make space in a full hand without payment or a cash reward. */
export function discardFromHand(s: GameState, who: Side, id: number): string | null {
  if (!legalTurn(s, who)) return "Finish the current step first.";
  const p = s.players[who];
  if (p.hand.length < HAND_LIMIT) return "You can only discard when your hand is full.";
  const c = findCard(id);
  if (!c || !p.hand.includes(id)) return "Card is not in your hand.";
  removeFrom(p.hand, id);
  p.suspended = p.suspended.filter((x) => x !== id);
  s.discard.push(id);
  record(s, (who === 0 ? "You discard " : "Rival discards ") + c.name + ".");
  return null;
}

export function tradeResources(s: GameState, who: Side, from: Color, to: Color): string | null {
  if (!legalTurn(s, who)) return "Finish the current step first.";
  const p = s.players[who];
  const rate = tradeRate(p);
  if (!isColor(from) || !isColor(to) || from === to) return "Choose two different resources.";
  if (p.res[from] < rate) return "You need " + rate + " " + resourceName(from) + " resources.";
  p.res[from] -= rate;
  p.res[to]++;
  record(
    s,
    (who === 0 ? "You trade " : "Rival trades ") +
      rate +
      " " +
      resourceName(from) +
      " for 1 " +
      resourceName(to) +
      ".",
  );
  return null;
}

/** The Rust Belt: swap one of your active distributors for one of the rival's. */
export function tradeDistributors(
  s: GameState,
  who: Side,
  ownId: number,
  rivalId: number,
  picks?: readonly CostColor[],
): string | null {
  if (!legalTurn(s, who)) return "Finish the current step first.";
  const p = s.players[who];
  const other = s.players[foe(who)];
  const own = findCard(ownId);
  const rival = findCard(rivalId);
  if (p.tradedDistributors) return "You may trade distributors only once per turn.";
  if (!hasCrewBonus(p, RUST_BELT)) return "Complete " + RUST_BELT + " to trade distributors.";
  if (
    own?.type !== "illegal" ||
    rival?.type !== "illegal" ||
    !p.active.includes(ownId) ||
    !other.active.includes(rivalId)
  )
    return "Choose one active distributor from each side.";
  const cost = [...own.cost, ...rival.cost];
  if (resolveCost(p, cost, picks) === null)
    return "Need " + cost.map(resourceName).join(" + ") + " to pay the target and gift costs.";
  pay(p, cost, picks);
  p.active[p.active.indexOf(ownId)] = rivalId;
  other.active[other.active.indexOf(rivalId)] = ownId;
  p.tradedDistributors = true;
  record(s, (who === 0 ? "You trade " : "Rival trades ") + own.name + " for " + rival.name + ".");
  enforceCapacity(s, who);
  enforceCapacity(s, foe(who));
  checkWin(s);
  return null;
}

export function useOperator(
  s: GameState,
  who: Side,
  opId: number,
  targetIds: readonly number[] | number,
  picks?: readonly CostColor[],
): string | null {
  if (!legalTurn(s, who)) return "Finish the current step first.";
  const p = s.players[who];
  const other = s.players[foe(who)];
  const op = findCard(opId);
  const ids = Array.isArray(targetIds) ? (targetIds as readonly number[]) : [targetIds as number];
  const trailerBonus = hasCrewBonus(other, "Trailer Park");
  if (!op || op.type !== "operator" || !p.active.includes(opId)) return "Activate this operator first.";
  if (ids.length !== 1) return "Choose one target.";
  const found = ids.map(findCard);
  if (
    found.some(
      (target, i) => !target || target.type !== "illegal" || !other.active.includes(ids[i] as number),
    )
  )
    return "Operators can only target active rival distributors. Legit businesses are protected.";
  const targets = found as Card[];
  const costs = targets.flatMap((target) => operatorCost(op, target));
  if (resolveCost(p, costs, picks) === null) return "Need " + costs.map(resourceName).join(" + ") + ".";
  pay(p, costs, picks);
  const affected: number[] = [];
  const killedIds: number[] = [];
  for (const [i, target] of targets.entries()) {
    const targetId = ids[i] as number;
    if (!other.active.includes(targetId)) continue;
    const fxIds =
      op.ability === "coerce"
        ? [
            targetId,
            ...other.active.filter(
              (id) => id !== targetId && card(id).type === "illegal" && card(id).crew === target.crew,
            ),
          ]
        : [targetId];
    for (const id of fxIds) {
      removeFrom(other.active, id);
      if (!affected.includes(id)) affected.push(id);
    }
    if (op.ability === "kill") {
      if (trailerBonus) {
        returnToHand(s, foe(who), targetId);
        record(s, target.name + " escapes the hit and returns to hand.");
      } else {
        s.discard.push(targetId);
        killedIds.push(targetId);
        const zombieIds = (s.zombieIds ??= []);
        if (!zombieIds.includes(targetId)) {
          zombieIds.push(targetId);
          (s.concealedZombieIds ??= []).push(targetId);
        }
        record(s, op.name + " kills " + target.name + ".");
      }
    } else if (op.ability === "coerce") {
      for (const id of fxIds) returnToHand(s, foe(who), id);
      record(s, op.name + " bounces " + fxIds.length + " active members of " + target.crew + ".");
    } else if (trailerBonus) {
      returnToHand(s, foe(who), targetId);
      record(s, target.name + " avoids being stolen and returns to hand.");
    } else if (illegalCount(p) >= capacity(p)) {
      p.hand.push(targetId);
      p.suspended.push(targetId);
      record(s, op.name + " steals " + target.name + "; it waits in hand for capacity.");
    } else {
      p.active.push(targetId);
      record(s, op.name + " steals " + target.name + " into the empire.");
    }
  }
  removeFrom(p.active, opId);
  s.discard.push(opId);
  enforceCapacity(s, foe(who));
  s.pendingOperatorFX = {
    who,
    opId,
    targets: affected,
    ...(killedIds.length ? { killedIds } : {}),
    destinations: affected.map((id) =>
      s.discard.includes(id)
        ? "Discarded"
        : other.hand.includes(id)
          ? who === 0
            ? "Rival hand"
            : "Your hand"
          : p.hand.includes(id)
            ? who === 0
              ? "Your hand · awaiting capacity"
              : "Rival hand · awaiting capacity"
            : who === 0
              ? "Your empire"
              : "Rival empire",
    ),
  };
  checkWin(s);
  return null;
}
