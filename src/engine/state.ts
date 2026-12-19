import { COLORS, CREW_NAMES, FARM_CREW, TUTORIAL_COLORS, card, crewMembers } from "./cards.ts";
import type { Card, Color, CostColor } from "./cards.ts";

export type Side = 0 | 1;
export const HUMAN: Side = 0;
export const RIVAL: Side = 1;
export const foe = (who: Side): Side => (who === 0 ? 1 : 0);

export type Bank = Record<Color, number>;
export type Phase = "ready" | "play" | "trim" | "draw_discard" | "legit_cash" | "over";
export type WinReason = "elimination" | "expansion";

export interface PlayerState {
  res: Bank;
  /** Active card ids in play order: distributors, legit businesses and operators. */
  active: number[];
  hand: number[];
  /** Price of the next paid draw this turn. */
  drawPrice: number;
  /** Cards in hand that lost their slot (capacity loss or a Fixer buy with no room). */
  suspended: number[];
  /** The Rust Belt: already traded distributors this turn. */
  tradedDistributors?: boolean;
}

export interface LogEntry {
  turn: number;
  side: number;
  msg: string;
}

/** What an operator just did, for the interface to present. Not part of saved state. */
export interface OperatorFx {
  who: Side;
  opId: number;
  targets: number[];
  destinations: string[];
  /** Targets actually killed by this action, not protected escapes. */
  killedIds?: number[];
}

export const STATE_VERSION = 1;

/** The complete, JSON-serializable game. */
export interface GameState {
  version: number;
  tutorial?: true;
  tutorialLesson?: {
    cashId: number;
    activateId: number;
    operatorId: number;
    targetId: number;
    legitId: number;
    operatorUsed?: true;
  };
  turn: number;
  current: Side;
  phase: Phase;
  winner: Side | null;
  winReason?: WinReason;
  players: [PlayerState, PlayerState];
  /** Draw pile; the last element is the top card. */
  deck: number[];
  discard: number[];
  /** Public history of distributor identities killed this game; never a card zone. */
  zombieIds?: number[];
  /** First-time victims whose undead art has not premiered on a visible return. */
  concealedZombieIds?: number[];
  /** Newest first, capped at 45 entries. */
  logs: LogEntry[];
  rngState: number;
  pendingDrawDiscard?: { who: Side; ids: number[] };
  pendingLegitCash?: { who: Side; drawnId: number };
  pendingOperatorFX?: OperatorFx;
}

/** The undead art debuts on a visible return, never during the first hit. */
export const isZombie = (
  game: Pick<GameState, "zombieIds" | "concealedZombieIds"> | undefined,
  id: number,
): boolean => !!game?.zombieIds?.includes(id) && !game.concealedZombieIds?.includes(id);

type HasActive = { readonly active: readonly number[] };
type HasHand = HasActive & { readonly hand: readonly number[] };
type HasBank = { readonly res: Readonly<Bank> };

export const emptyBank = (): Bank => ({ Green: 0, Blue: 0, Black: 0, White: 0, Yellow: 0, Purple: 0 });
export const total = (bank: Readonly<Bank>): number => COLORS.reduce((sum, c) => sum + bank[c], 0);

const countType = (ids: readonly number[], type: Card["type"]) =>
  ids.filter((id) => card(id).type === type).length;

/** Businesses count toward victory; operators do not. */
export const bizCount = (p: HasActive): number =>
  p.active.filter((id) => card(id).type !== "operator").length;
export const illegalCount = (p: HasActive): number => countType(p.active, "illegal");
export const legitCount = (p: HasActive): number => countType(p.active, "legit");
export const gameColors = (game: Pick<GameState, "tutorial">): readonly Color[] =>
  game.tutorial ? TUTORIAL_COLORS : COLORS;
export const LEGIT_BUSINESSES_TO_WIN = 3;
export const victoryTarget = (game: Pick<GameState, "tutorial">): number => (game.tutorial ? 6 : 12);
export const victoryProgress = (game: Pick<GameState, "tutorial">, p: HasActive): number =>
  game.tutorial ? illegalCount(p) : bizCount(p);
export const operatorCount = (p: HasActive): number => countType(p.active, "operator");
export const legitPossessionCount = (p: HasHand): number => countType([...p.active, ...p.hand], "legit");

export const complete = (p: HasActive, crew: string): boolean => {
  const members = crewMembers(crew);
  return members.length > 0 && members.every((c) => p.active.includes(c.id));
};
export const hasCrewBonus = complete;
export const crewBonus = (p: HasActive): number => CREW_NAMES.filter((crew) => complete(p, crew)).length;

export const operatorLimit = (_p?: unknown): number => 2;
export const resourceLimit = (p: HasActive): number => (hasCrewBonus(p, "Night Shift") ? 12 : 10);
export const tradeRate = (p: HasActive): number => (hasCrewBonus(p, FARM_CREW) ? 2 : 4);
export const capacity = (p: HasActive): number => 3 * (legitCount(p) + 1);
export const operatorTargetLimit = (p: HasActive, op: Card): number =>
  (op.ability === "kill" && hasCrewBonus(p, "Club Circuit")) ||
  (op.ability === "buy" && hasCrewBonus(p, "Arts District"))
    ? 2
    : 1;
export const stealCapacity = (p: HasHand): number =>
  Math.max(0, capacity(p) - illegalCount(p)) + Math.max(0, 7 - p.hand.length);
export const activationCost = (c: Card, p?: HasActive): readonly CostColor[] =>
  c.type === "operator" && p && hasCrewBonus(p, "The Burbs") ? [] : c.cost;

export function income(p: HasActive): Bank {
  const bank = emptyBank();
  const nightShift = hasCrewBonus(p, "Night Shift");
  for (const id of p.active) {
    const c = card(id);
    if (c.type === "illegal" || (nightShift && c.type === "legit")) bank[c.color] += 1;
  }
  return bank;
}

/** Spends from the largest stack first; returns [] when `n` resources are not available. */
export function autoPayment(p: HasBank, n: number): Color[] {
  const res = { ...p.res };
  const chosen: Color[] = [];
  for (let k = 0; k < n; k++) {
    const color = [...COLORS].sort((a, b) => res[b] - res[a])[0] as Color;
    if (!res[color]) return [];
    chosen.push(color);
    res[color]--;
  }
  return chosen;
}

/**
 * Resolves a cost into the exact resources to spend, or null when it cannot be
 * paid. `picks` chooses the colors for "Any"; omitted, they are chosen automatically.
 */
export function resolveCost(
  p: HasBank,
  cost: readonly CostColor[],
  picks?: readonly CostColor[],
): Color[] | null {
  const bank = { ...p.res };
  const fixed = cost.filter((c): c is Color => c !== "Any");
  const n = cost.length - fixed.length;
  if (!fixed.every((c) => COLORS.includes(c))) return null;
  for (const c of fixed) {
    if (!bank[c]) return null;
    bank[c]--;
  }
  const generic = picks === undefined ? autoPayment({ res: bank }, n) : picks;
  if (generic.length !== n) return null;
  const paid: Color[] = [...fixed];
  for (const c of generic) {
    if (c === "Any" || !COLORS.includes(c) || !bank[c]) return null;
    bank[c]--;
    paid.push(c);
  }
  return paid;
}
export const afford = (p: HasBank, cost: readonly CostColor[]): boolean => resolveCost(p, cost) !== null;

export const operatorCost = (op: Card, target: Card): CostColor[] =>
  op.ability === "buy" ? [...target.cost, ...target.cost] : [...target.cost];

/** The player may take ordinary actions: their turn, in play, not over the resource limit. */
export const legalTurn = (s: GameState, who: Side): boolean =>
  s.phase === "play" &&
  s.winner === null &&
  s.current === who &&
  total(s.players[who].res) <= resourceLimit(s.players[who]);

/** A deep copy. Game data is plain JSON, so this needs nothing from the host. */
export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
