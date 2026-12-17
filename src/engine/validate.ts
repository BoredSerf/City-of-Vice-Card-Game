import { CARDS, COLORS, currentCrewText, findCard } from "./cards.ts";
import { STATE_VERSION } from "./state.ts";
import type { GameState, LogEntry, Phase, PlayerState, Side } from "./state.ts";

const PHASES: readonly Phase[] = ["ready", "play", "trim", "draw_discard", "legit_cash", "over"];

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
const isSide = (v: unknown): v is Side => v === 0 || v === 1;
const isIds = (v: unknown): v is number[] => Array.isArray(v) && v.every((id) => findCard(id) !== undefined);

function readPlayer(v: unknown): PlayerState | null {
  if (!isObject(v) || !isObject(v.res)) return null;
  const res = v.res;
  if (!COLORS.every((c) => isCount(res[c]))) return null;
  if (!isIds(v.active) || !isIds(v.hand) || !isIds(v.suspended)) return null;
  if (!isCount(v.drawPrice) || v.drawPrice < 1) return null;
  const hand = v.hand;
  if (new Set(v.suspended).size !== v.suspended.length || !v.suspended.every((id) => hand.includes(id)))
    return null;
  const player: PlayerState = {
    res: Object.fromEntries(COLORS.map((c) => [c, res[c]])) as PlayerState["res"],
    active: [...v.active],
    hand: [...v.hand],
    drawPrice: v.drawPrice,
    suspended: [...v.suspended],
  };
  if (typeof v.tradedDistributors === "boolean") player.tradedDistributors = v.tradedDistributors;
  return player;
}

function readLogs(v: unknown): LogEntry[] | null {
  if (!Array.isArray(v) || v.length > 45) return null;
  const logs: LogEntry[] = [];
  for (const entry of v) {
    if (!isObject(entry) || !isCount(entry.turn) || !isSide(entry.side) || typeof entry.msg !== "string")
      return null;
    logs.push({ turn: entry.turn, side: entry.side, msg: currentCrewText(entry.msg) });
  }
  return logs;
}

/**
 * Checks untrusted data (a saved game) and returns a clean copy, or null when
 * it is malformed, from another version, or describes an impossible game.
 */
export function validateGame(value: unknown): GameState | null {
  if (!isObject(value) || value.version !== STATE_VERSION) return null;
  if (!isCount(value.turn) || value.turn < 1 || !isSide(value.current)) return null;
  const phase = PHASES.find((p) => p === value.phase);
  if (!phase) return null;
  if (!Array.isArray(value.players) || value.players.length !== 2) return null;
  const first = readPlayer(value.players[0]);
  const second = readPlayer(value.players[1]);
  const logs = readLogs(value.logs);
  if (!first || !second || !logs) return null;
  if (!isIds(value.deck) || !isIds(value.discard)) return null;
  if (!isCount(value.rngState) || value.rngState > 0xffffffff) return null;

  // Every card is in exactly one place.
  const everywhere = [
    ...value.deck,
    ...value.discard,
    ...first.active,
    ...first.hand,
    ...second.active,
    ...second.hand,
  ];
  if (everywhere.length !== CARDS.length || new Set(everywhere).size !== CARDS.length) return null;

  const state: GameState = {
    version: STATE_VERSION,
    turn: value.turn,
    current: value.current,
    phase,
    winner: null,
    players: [first, second],
    deck: [...value.deck],
    discard: [...value.discard],
    logs,
    rngState: value.rngState,
  };

  if (value.zombieIds !== undefined) {
    const ids = value.zombieIds;
    if (
      !isIds(ids) ||
      new Set(ids).size !== ids.length ||
      !ids.every((id) => findCard(id)?.type === "illegal")
    )
      return null;
    state.zombieIds = [...ids];
  }

  if (value.concealedZombieIds !== undefined) {
    const ids = value.concealedZombieIds;
    if (!isIds(ids) || new Set(ids).size !== ids.length || !ids.every((id) => state.zombieIds?.includes(id)))
      return null;
    state.concealedZombieIds = [...ids];
  }

  if (value.winner !== null) {
    if (!isSide(value.winner) || phase !== "over") return null;
    if (value.winReason !== "elimination" && value.winReason !== "expansion") return null;
    state.winner = value.winner;
    state.winReason = value.winReason;
  } else if (phase === "over") return null;

  const drawDiscard = value.pendingDrawDiscard;
  if (drawDiscard !== undefined) {
    if (!isObject(drawDiscard) || !isSide(drawDiscard.who) || !isIds(drawDiscard.ids)) return null;
    if (drawDiscard.ids.length !== 2 || drawDiscard.ids[0] === drawDiscard.ids[1]) return null;
    state.pendingDrawDiscard = { who: drawDiscard.who, ids: [...drawDiscard.ids] };
  }
  const legitCash = value.pendingLegitCash;
  if (legitCash !== undefined) {
    if (!isObject(legitCash) || !isSide(legitCash.who) || findCard(legitCash.drawnId)?.type !== "legit")
      return null;
    state.pendingLegitCash = { who: legitCash.who, drawnId: legitCash.drawnId as number };
  }
  // A forced decision must actually be answerable by the player it waits on.
  const hand = state.players[state.current].hand;
  if (phase === "draw_discard") {
    const pending = state.pendingDrawDiscard;
    if (!pending || pending.who !== state.current || !pending.ids.every((id) => hand.includes(id)))
      return null;
  }
  if (phase === "legit_cash") {
    const pending = state.pendingLegitCash;
    if (!pending || pending.who !== state.current || !hand.includes(pending.drawnId)) return null;
  }
  return state;
}
