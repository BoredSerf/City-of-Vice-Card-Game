import { currentCrewText, hasCrewBonus, validateGame } from "../engine/index.ts";
import { enforceCapacity } from "../engine/rules.ts";
import type { GameState } from "../engine/index.ts";

/** A game in progress plus the interface state that should survive a reload. */
export interface Session {
  game: GameState;
  /** What the rival did on its current or most recent turn. */
  aiRecap?: { turn: number; events: string[] };
  /** Which sides have already been announced as one business from victory. */
  victoryWarnings: [boolean, boolean];
  /** Actions the rival has taken this turn (it must hand back at the limit). */
  rivalSteps: number;
  /** Null for older saves that cannot prove a match was operator-free. */
  usedOperator: boolean | null;
  achievementsRecorded: boolean;
  newAchievements: string[];
}

export const SAVE_KEY = "city-of-vice-save-v1";
const SAVE_VERSION = 1;

export type LoadResult =
  | { status: "none" }
  | { status: "ok"; session: Session }
  /** Something is stored but cannot be used. It is left untouched until a new game replaces it. */
  | { status: "invalid" };

export function newSession(game: GameState): Session {
  return {
    game,
    victoryWarnings: [false, false],
    rivalSteps: 0,
    usedOperator: false,
    achievementsRecorded: false,
    newAchievements: [],
  };
}

const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

export function loadSession(storage: Storage): LoadResult {
  let raw: string | null;
  try {
    raw = storage.getItem(SAVE_KEY);
  } catch {
    return { status: "none" };
  }
  if (raw === null) return { status: "none" };
  try {
    const saved = JSON.parse(raw) as Record<string, unknown> | null;
    if (typeof saved !== "object" || saved === null || saved.saveVersion !== SAVE_VERSION)
      return { status: "invalid" };
    const game = validateGame(saved.game);
    if (!game) return { status: "invalid" };
    // Older Arts District saves may have active cards above the restored cap.
    if (game.winner === null)
      for (const side of [0, 1] as const)
        if (hasCrewBonus(game.players[side], "Arts District")) enforceCapacity(game, side);
    const session = newSession(game);
    const recap = saved.aiRecap as { turn?: unknown; events?: unknown } | undefined;
    if (recap && Number.isInteger(recap.turn) && isStrings(recap.events))
      session.aiRecap = { turn: recap.turn as number, events: recap.events.map(currentCrewText) };
    const warnings = saved.victoryWarnings;
    if (Array.isArray(warnings) && warnings.length === 2)
      session.victoryWarnings = [warnings[0] === true, warnings[1] === true];
    if (Number.isInteger(saved.rivalSteps) && (saved.rivalSteps as number) >= 0)
      session.rivalSteps = saved.rivalSteps as number;
    session.usedOperator = typeof saved.usedOperator === "boolean" ? saved.usedOperator : null;
    session.achievementsRecorded = saved.achievementsRecorded === true;
    if (isStrings(saved.newAchievements)) session.newAchievements = saved.newAchievements;
    return { status: "ok", session };
  } catch {
    return { status: "invalid" };
  }
}

export function saveSession(storage: Storage, session: Session): void {
  try {
    storage.setItem(SAVE_KEY, JSON.stringify({ saveVersion: SAVE_VERSION, ...session }));
  } catch {
    // Storage may be full or disabled; play continues without saving.
  }
}

export function clearSession(storage: Storage): void {
  try {
    storage.removeItem(SAVE_KEY);
  } catch {
    // Nothing to clear.
  }
}
