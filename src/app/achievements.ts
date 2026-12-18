import {
  card,
  COLORS,
  CREW_NAMES,
  currentCrewText,
  earnedVictoryAchievements,
  resourceName,
} from "../engine/index.ts";
import type { Color, GameState } from "../engine/index.ts";

export interface Achievement {
  id: string;
  name: string;
  description: string;
  badge:
    | { kind: "elimination" }
    | { kind: "streak" }
    | { kind: "dove" }
    | { kind: "zombie" }
    | { kind: "world" }
    | { kind: "footsteps" }
    | { kind: "crew"; crew: string }
    | { kind: "resource"; color: Color };
}

export const ACHIEVEMENTS: readonly Achievement[] = [
  {
    id: "brutal",
    name: "Brutal Victory",
    description: "Win by eliminating every rival distributor.",
    badge: { kind: "elimination" },
  },
  { id: "streak-10", name: "Untouchable", description: "Win 10 games in a row.", badge: { kind: "streak" } },
  {
    // Stable ID so earned copies survive the rename.
    id: "clean-hands",
    name: "Unhostile Takeover",
    description: "Win a regular match without using an operator.",
    badge: { kind: "dove" },
  },
  {
    id: "zombie-attack",
    name: "Zombie Attack!",
    description: "Activate a zombie distributor in a regular match.",
    badge: { kind: "zombie" },
  },
  {
    id: "model-un",
    name: "Model UN",
    description: "Win with at least one active distributor from every crew.",
    badge: { kind: "world" },
  },
  {
    id: "baby-steps",
    name: "Baby Steps",
    description: "Win the tutorial.",
    badge: { kind: "footsteps" },
  },
  ...CREW_NAMES.map((name) => ({
    id: "crew-" + name,
    name: name + " Crew",
    description: "Win with all three members of " + name + " active.",
    badge: { kind: "crew" as const, crew: name },
  })),
  ...COLORS.map((color) => ({
    id: "monopoly-" + color,
    name: color + " Monopoly",
    description: "Win with every " + resourceName(color) + " business active, including its legit business.",
    badge: { kind: "resource" as const, color },
  })),
];

export interface AchievementRecord {
  earned: string[];
  winStreak: number;
}

/** The same key and shape as the prototype, so earned achievements carry over. */
export const ACHIEVEMENT_KEY = "city-of-vice-achievements-v1";

export function loadAchievements(storage: Storage): AchievementRecord {
  try {
    const saved: unknown = JSON.parse(storage.getItem(ACHIEVEMENT_KEY) ?? "null");
    if (typeof saved === "object" && saved !== null) {
      const { earned, winStreak } = saved as { earned?: unknown; winStreak?: unknown };
      if (Array.isArray(earned) && Number.isInteger(winStreak) && (winStreak as number) >= 0)
        return {
          earned: [
            ...new Set(
              earned
                .filter((id): id is string => typeof id === "string")
                .map((id) => (id.startsWith("crew-") ? "crew-" + currentCrewText(id.slice(5)) : id))
                .filter((id) => ACHIEVEMENTS.some((a) => a.id === id)),
            ),
          ],
          winStreak: winStreak as number,
        };
    }
  } catch {
    // Unreadable storage counts as no achievements yet.
  }
  return { earned: [], winStreak: 0 };
}

export function saveAchievements(storage: Storage, record: AchievementRecord): void {
  try {
    storage.setItem(ACHIEVEMENT_KEY, JSON.stringify(record));
  } catch {
    // Storage may be full or disabled; the game stays playable.
  }
}

/** Grants a badge once without affecting the current win streak. */
export function unlockAchievement(record: AchievementRecord, id: string): AchievementRecord {
  return record.earned.includes(id) ? record : { ...record, earned: [...record.earned, id] };
}

/** Folds a finished game into the record; `unlocked` lists badges earned by the outcome. */
export function recordOutcome(
  record: AchievementRecord,
  game: GameState,
  usedOperator: boolean | null = null,
): { record: AchievementRecord; unlocked: string[] } {
  if (game.winner === null) return { record, unlocked: [] };
  if (game.tutorial) {
    const next = game.winner === 0 ? unlockAchievement(record, "baby-steps") : record;
    return { record: next, unlocked: next === record ? [] : ["baby-steps"] };
  }
  if (game.winner !== 0) return { record: { earned: record.earned, winStreak: 0 }, unlocked: [] };
  const winStreak = record.winStreak + 1;
  const won = earnedVictoryAchievements(game, winStreak);
  if (usedOperator === false) won.push("clean-hands");
  const crews = new Set(
    game.players[0].active
      .map(card)
      .filter((c) => c.type === "illegal")
      .map((c) => c.crew),
  );
  if (CREW_NAMES.every((crew) => crews.has(crew))) won.push("model-un");
  const before = new Set(record.earned);
  return {
    record: { earned: [...new Set([...record.earned, ...won])], winStreak },
    unlocked: won.filter((id) => !before.has(id)),
  };
}
