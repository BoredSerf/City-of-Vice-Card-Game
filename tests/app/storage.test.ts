import { describe, expect, it } from "vitest";
import {
  ACHIEVEMENTS,
  ACHIEVEMENT_KEY,
  loadAchievements,
  recordOutcome,
  saveAchievements,
} from "../../src/app/achievements.ts";
import { SAVE_KEY, clearSession, loadSession, newSession, saveSession } from "../../src/app/storage.ts";
import { apply, newGame } from "../../src/engine/index.ts";
import type { GameState } from "../../src/engine/index.ts";

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, String(value)),
  };
}

function game(): GameState {
  const dealt = newGame(5, 3);
  if (!dealt.ok) throw new Error(dealt.error);
  const started = apply(dealt.state, 0, { type: "collect_income" });
  if (!started.ok) throw new Error(started.error);
  return started.state;
}

describe("saved sessions", () => {
  it("round-trips a game with its interface state", () => {
    const storage = memoryStorage();
    expect(loadSession(storage)).toEqual({ status: "none" });
    const session = {
      ...newSession(game()),
      aiRecap: { turn: 1, events: ["Rival collects 1 resources."] },
      rivalSteps: 3,
      usedOperator: true,
    };
    session.victoryWarnings = [true, false];
    saveSession(storage, session);
    expect(loadSession(storage)).toEqual({ status: "ok", session });
    clearSession(storage);
    expect(loadSession(storage)).toEqual({ status: "none" });
  });

  it("reports unusable saves and leaves them untouched", () => {
    const storage = memoryStorage();
    const broken = game();
    broken.deck.pop();
    const payloads = [
      "not json",
      "null",
      "{}",
      JSON.stringify({ saveVersion: 2, game: game() }),
      JSON.stringify({ saveVersion: 1, game: broken }),
      JSON.stringify({ version: 7, phase: "play" }), // a prototype save
    ];
    for (const payload of payloads) {
      storage.setItem(SAVE_KEY, payload);
      expect(loadSession(storage)).toEqual({ status: "invalid" });
      expect(storage.getItem(SAVE_KEY)).toBe(payload);
    }
  });

  it("ignores malformed interface extras but keeps the game", () => {
    const storage = memoryStorage();
    storage.setItem(
      SAVE_KEY,
      JSON.stringify({
        saveVersion: 1,
        game: game(),
        aiRecap: { turn: "x" },
        victoryWarnings: "no",
        rivalSteps: -2,
      }),
    );
    expect(loadSession(storage)).toEqual({
      status: "ok",
      session: { ...newSession(game()), usedOperator: null },
    });
  });

  it("keeps playing when storage throws", () => {
    const failing = {
      ...memoryStorage(),
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("full");
      },
    } as Storage;
    expect(loadSession(failing)).toEqual({ status: "none" });
    expect(() => saveSession(failing, newSession(game()))).not.toThrow();
  });
});

describe("achievements", () => {
  const won = (reason: "elimination" | "expansion", active: number[]): GameState => {
    const s = game();
    s.winner = 0;
    s.winReason = reason;
    s.phase = "over";
    s.players[0].active = active;
    return s;
  };

  it("lists eighteen achievements", () => {
    expect(ACHIEVEMENTS).toHaveLength(18);
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(18);
  });

  it("awards a win once, tracks the streak, and resets it on a loss", () => {
    const first = recordOutcome({ earned: [], winStreak: 9 }, won("elimination", [0, 1, 2, 8, 19, 23, 24]));
    expect(first.record.winStreak).toBe(10);
    expect(first.unlocked.sort()).toEqual(["brutal", "crew-The Docks", "monopoly-Green", "streak-10"].sort());

    const second = recordOutcome(first.record, won("expansion", [0, 1, 2]));
    expect(second.unlocked).toEqual([]);
    expect(second.record.earned).toEqual(first.record.earned);

    const lost = { ...won("expansion", []), winner: 1 as const };
    expect(recordOutcome(second.record, lost).record).toEqual({ earned: first.record.earned, winStreak: 0 });
    expect(recordOutcome(second.record, game())).toEqual({ record: second.record, unlocked: [] });
  });

  it("grants Unhostile Takeover only for a verified operator-free regular win", () => {
    const victory = won("expansion", []);
    const record = { earned: [], winStreak: 0 };
    expect(recordOutcome(record, victory, false).unlocked).toContain("clean-hands");
    expect(recordOutcome(record, victory, true).unlocked).not.toContain("clean-hands");
    expect(recordOutcome(record, victory, null).unlocked).not.toContain("clean-hands");
    expect(recordOutcome(record, { ...victory, tutorial: true }, false).unlocked).toEqual([]);
    expect(recordOutcome(record, { ...victory, winner: 1 }, false).unlocked).toEqual([]);
  });

  it("reads the prototype's stored record and ignores junk", () => {
    const storage = memoryStorage();
    expect(loadAchievements(storage)).toEqual({ earned: [], winStreak: 0 });
    storage.setItem(ACHIEVEMENT_KEY, JSON.stringify({ earned: ["brutal", "made-up"], winStreak: 4 }));
    expect(loadAchievements(storage)).toEqual({ earned: ["brutal"], winStreak: 4 });
    storage.setItem(ACHIEVEMENT_KEY, "{broken");
    expect(loadAchievements(storage)).toEqual({ earned: [], winStreak: 0 });
    saveAchievements(storage, { earned: ["brutal"], winStreak: 1 });
    expect(loadAchievements(storage)).toEqual({ earned: ["brutal"], winStreak: 1 });
  });
});
