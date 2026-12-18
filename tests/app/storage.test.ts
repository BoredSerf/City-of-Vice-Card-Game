import { describe, expect, it } from "vitest";
import {
  ACHIEVEMENTS,
  ACHIEVEMENT_KEY,
  loadAchievements,
  recordOutcome,
  saveAchievements,
} from "../../src/app/achievements.ts";
import { SAVE_KEY, clearSession, loadSession, newSession, saveSession } from "../../src/app/storage.ts";
import { apply, FARM_CREW, newGame, tradeRate } from "../../src/engine/index.ts";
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

  it("lists twenty achievements", () => {
    expect(ACHIEVEMENTS).toHaveLength(20);
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(20);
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
    expect(recordOutcome(record, { ...victory, tutorial: true }, false).unlocked).not.toContain(
      "clean-hands",
    );
    expect(recordOutcome(record, { ...victory, winner: 1 }, false).unlocked).toEqual([]);
  });

  it("requires every crew active for Model UN and allows duplicate crews in an expansion win", () => {
    const record = { earned: [], winStreak: 0 };
    const delegates = [0, 3, 6, 9, 12, 15, 18, 21];
    const elimination = won("elimination", [...delegates, 31]);
    expect(recordOutcome(record, elimination, true).unlocked).toContain("model-un");
    const expansion = won("expansion", [...delegates, 1, 24, 25, 26]);
    expect(recordOutcome(record, expansion, false).unlocked).toContain("model-un");
    const missing = won("expansion", [0, 1, 2, 3, 6, 9, 12, 15, 18, 24, 25, 26]);
    missing.players[0].hand = [21];
    expect(recordOutcome(record, missing, false).unlocked).not.toContain("model-un");
    expect(recordOutcome(record, { ...expansion, winner: 1 }, false).unlocked).toEqual([]);
    expect(recordOutcome(record, { ...expansion, tutorial: true }, false).unlocked).toEqual(["baby-steps"]);
    const prior = { earned: ["model-un"], winStreak: 2 };
    expect(recordOutcome(prior, missing, false).record.earned).toContain("model-un");
    expect(recordOutcome(prior, expansion, false).unlocked).not.toContain("model-un");
  });

  it("awards Baby Steps once without touching the regular win streak", () => {
    const record = { earned: ["brutal"], winStreak: 9 };
    const tutorial = { ...won("expansion", [0, 3, 8]), tutorial: true as const };
    expect(recordOutcome(record, { ...tutorial, winner: 1 }, false)).toEqual({ record, unlocked: [] });
    const first = recordOutcome(record, tutorial, false);
    expect(first).toEqual({
      record: { earned: ["brutal", "baby-steps"], winStreak: 9 },
      unlocked: ["baby-steps"],
    });
    expect(recordOutcome(first.record, tutorial, false)).toEqual({ record: first.record, unlocked: [] });
  });

  it("keeps the renamed farm crew’s saved badge and trade bonus", () => {
    const storage = memoryStorage();
    storage.setItem(
      ACHIEVEMENT_KEY,
      JSON.stringify({
        earned: ["crew-Hill Country", "crew-The Boonies", "crew-" + FARM_CREW, "model-un"],
        winStreak: 4,
      }),
    );
    expect(loadAchievements(storage)).toEqual({ earned: ["crew-" + FARM_CREW, "model-un"], winStreak: 4 });
    expect(tradeRate({ active: [21, 22, 23] })).toBe(2);
    expect(tradeRate({ active: [21, 22] })).toBe(4);
    const session = newSession(game());
    session.game.logs = [{ turn: 1, side: 0, msg: "Hill Country complete!" }];
    session.aiRecap = { turn: 1, events: ["Rival activates The Boonies."] };
    saveSession(storage, session);
    const loaded = loadSession(storage);
    expect(loaded.status).toBe("ok");
    if (loaded.status !== "ok") throw new Error("Could not load legacy match");
    expect(loaded.session.game.logs[0]?.msg).toBe(FARM_CREW + " complete!");
    expect(loaded.session.aiRecap?.events).toEqual(["Rival activates " + FARM_CREW + "."]);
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
