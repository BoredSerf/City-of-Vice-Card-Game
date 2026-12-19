// @vitest-environment happy-dom
/** The interface, driven through the same DOM a player clicks. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACHIEVEMENT_KEY } from "../../src/app/achievements.ts";
import { SAVE_KEY, loadSession, newSession, saveSession } from "../../src/app/storage.ts";
import {
  CARDS,
  COLORS,
  CREW_NAMES,
  activationCost,
  apply,
  card,
  emptyBank,
  newGame,
  newTutorial,
} from "../../src/engine/index.ts";
import * as engine from "../../src/engine/index.ts";
import type { GameState } from "../../src/engine/index.ts";
import { mount } from "../../src/ui/app.ts";
import { crewMark, mark, OPERATOR_EFFECTS, suit, textWithCards } from "../../src/ui/html.ts";

const shell = readFileSync(resolve(process.cwd(), "web/index.html"), "utf8");
const markup = shell.match(/<main id="vice-smart"[\s\S]*<\/main>/)?.[0];
if (!markup) throw new Error("web/index.html has no <main id=vice-smart>");

let app: { destroy(): void } | undefined;

function start(seed = 7): HTMLElement {
  app?.destroy();
  document.body.innerHTML = markup as string;
  const root = document.getElementById("vice-smart") as HTMLElement;
  app = mount(root, { storage: localStorage, seed: () => seed });
  return root;
}

const find = (selector: string) => document.querySelector<HTMLElement>(selector);
const text = (selector: string) => find(selector)?.textContent?.trim() ?? "";
const shown = (selector: string) => {
  const node = find(selector);
  return node !== null && !node.hidden;
};
function click(selector: string): void {
  const node = find(selector);
  if (!node) throw new Error("Nothing to click: " + selector);
  if ((node as HTMLButtonElement).disabled) throw new Error("Disabled: " + selector);
  node.click();
}
const handIds = () =>
  [...document.querySelectorAll("#v-hand [data-action=inspect]")].map((n) =>
    Number(n.getAttribute("data-id")),
  );

/** Lets timers run, acknowledging result and warning dialogs, until the player can act. */
function untilPlayerTurn(): void {
  for (let i = 0; i < 400; i++) {
    for (const action of ["operator-ok", "warning-ok"]) {
      const ok = find(`[data-action="${action}"]`);
      if (ok && !ok.closest("[hidden]")) ok.click();
    }
    if (/^End turn$|^Keep \d+ resources$/.test(text("#v-end .v-desktop-word")) || shown("#v-lobby")) return;
    vi.advanceTimersByTime(200);
  }
  throw new Error("The rival's turn did not finish");
}

function dealt(seed: number, opening: number): GameState {
  const result = newGame(seed, opening);
  if (!result.ok) throw new Error(result.error);
  return result.state;
}

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
});
afterEach(() => {
  app?.destroy();
  app = undefined;
  vi.useRealTimers();
});

describe("menu", () => {
  it("opens on the menu with no board and no resume button", () => {
    start();
    expect(shown("#v-lobby")).toBe(true);
    expect(shown("#v-game-board")).toBe(false);
    expect(text('[data-action="opening"]')).toBe("New game");
    expect(find('[data-action="resume"]')).toBeNull();
  });

  it("shows the rules and the twenty achievements", () => {
    start();
    click('[data-action="show-rules"]');
    expect(text("#v-lobby h1")).toBe("Rules");
    click('[data-action="main-menu"]');
    click('[data-action="show-achievements"]');
    expect(text(".v-achievements-intro")).toContain("0 of 20 earned");
    expect(document.querySelectorAll(".v-achievement")).toHaveLength(20);
  });
});

it("shows the current symbols for locked and earned achievements", () => {
  localStorage.setItem(
    ACHIEVEMENT_KEY,
    JSON.stringify({ earned: ["brutal", "clean-hands", "crew-Night Shift", "monopoly-White"], winStreak: 2 }),
  );
  start();
  click('[data-action="show-achievements"]');
  const iconMarkup = (html: string) => {
    const template = document.createElement("template");
    template.innerHTML = html;
    return template.innerHTML;
  };
  expect([...document.querySelectorAll(".v-achievement-icon")].map((node) => node.innerHTML)).toEqual(
    [
      mark(OPERATOR_EFFECTS.kill.icon),
      mark("trophy"),
      mark("dove"),
      mark("zombie"),
      mark("world"),
      mark("footsteps"),
      ...CREW_NAMES.map(crewMark),
      ...COLORS.map(suit),
    ].map(iconMarkup),
  );
  expect(
    [...document.querySelectorAll(".v-achievement.is-earned strong")].map((node) => node.textContent),
  ).toEqual(["Brutal Victory", "Unhostile Takeover", "Night Shift Crew", "White Monopoly"]);
});

describe("a new game", () => {
  it("deals the seeded game for the chosen opening distributor", () => {
    start(7);
    click('[data-action="opening"]');
    expect(document.querySelectorAll('[data-action="choose-opening"]')).toHaveLength(24);
    click('[data-action="choose-opening"][data-id="5"]');

    expect(shown("#v-game-board")).toBe(true);
    expect(shown("#v-lobby")).toBe(false);
    expect(handIds()).toEqual(dealt(7, 5).players[0].hand);
    expect(find("#v-end")?.getAttribute("aria-label")).toBe("Collect income · 1");
  });

  it("collects income once, then the rival plays on a timer and income is automatic", () => {
    start(7);
    click('[data-action="opening"]');
    click('[data-action="choose-opening"][data-id="5"]');
    click("#v-end");
    expect(text("#v-end .v-desktop-word")).toBe("End turn");
    expect(text("#v-message")).toContain("Income collected");

    click("#v-end");
    expect(text("#v-end .v-desktop-word")).toBe("Rival is playing…");
    expect((find("#v-end") as HTMLButtonElement).disabled).toBe(true);
    untilPlayerTurn();

    expect(text("#v-end .v-desktop-word")).toBe("End turn");
    expect(text("#v-message")).toContain("Your turn. Income collected.");
    expect(shown("#v-recap")).toBe(true);
    const saved = loadSession(localStorage);
    if (saved.status !== "ok") throw new Error("no save");
    expect([saved.session.game.turn, saved.session.game.current, saved.session.game.phase]).toEqual([
      2,
      0,
      "play",
    ]);
  });

  it("draws a card through the decision panel", () => {
    start(7);
    click('[data-action="opening"]');
    click('[data-action="choose-opening"][data-id="5"]');
    click("#v-end");
    const before = handIds();
    click("#v-draw");
    expect(shown("#v-decision")).toBe(true);
    click('[data-action="draw-confirm"]');
    const saved = loadSession(localStorage);
    if (saved.status !== "ok") throw new Error("no save");
    const game = saved.session.game;
    expect(game.players[0].hand.length + game.discard.length).toBe(before.length + 1);
    expect(game.players[0].drawPrice).toBe(2);
  });
});

describe("saved games", () => {
  it("resumes the same game after a reload", () => {
    start(7);
    click('[data-action="opening"]');
    click('[data-action="choose-opening"][data-id="5"]');
    click("#v-end");
    click("#v-end");
    untilPlayerTurn();
    const before = {
      hand: find("#v-hand")?.innerHTML,
      empire: find("#v-empire")?.innerHTML,
      turn: text("#v-turn"),
    };

    start(999); // a reload: same storage, fresh page
    expect(shown("#v-lobby")).toBe(true);
    click('[data-action="resume"]');
    expect(shown("#v-game-board")).toBe(true);
    expect({
      hand: find("#v-hand")?.innerHTML,
      empire: find("#v-empire")?.innerHTML,
      turn: text("#v-turn"),
    }).toEqual(before);
    expect(text("#v-end .v-desktop-word")).toBe("End turn");
  });

  it("picks the rival's turn back up when the reload happened mid-turn", () => {
    const playing = apply(dealt(3, 4), 0, { type: "collect_income" });
    const rivalTurn = playing.ok ? apply(playing.state, 0, { type: "end_turn" }) : playing;
    if (!rivalTurn.ok) throw new Error(rivalTurn.error);
    saveSession(localStorage, newSession(rivalTurn.state));

    start();
    click('[data-action="resume"]');
    expect(text("#v-end .v-desktop-word")).toBe("Rival is playing…");
    untilPlayerTurn();
    expect(text("#v-end .v-desktop-word")).toBe("End turn");
  });

  it("reports an unreadable save and keeps it until a new game replaces it", () => {
    localStorage.setItem(SAVE_KEY, '{"version":7,"phase":"play"}');
    start();
    expect(text("#v-lobby")).toContain("A saved game could not be read");
    expect(find('[data-action="resume"]')).toBeNull();
    expect(localStorage.getItem(SAVE_KEY)).toBe('{"version":7,"phase":"play"}');

    click('[data-action="opening"]');
    click('[data-action="choose-opening"][data-id="0"]');
    expect(loadSession(localStorage).status).toBe("ok");
  });
});

describe("winning", () => {
  it("announces Baby Steps on a tutorial win without changing a saved match or streak", () => {
    saveSession(localStorage, newSession(dealt(1, 0)));
    const standardSave = localStorage.getItem(SAVE_KEY);
    localStorage.setItem(ACHIEVEMENT_KEY, JSON.stringify({ earned: ["brutal"], winStreak: 9 }));
    const practice = newTutorial(7);
    const pool = engine.TUTORIAL_CARDS.filter((c) => c.type === "illegal");
    const starterIds = pool.slice(0, 5).map((c) => c.id);
    const last = pool[5]!;
    const rival = pool[6]!;
    const business = engine.TUTORIAL_CARDS.find((c) => c.type === "legit")!;
    practice.players[0].active = [...starterIds, business.id];
    practice.players[0].hand = [last.id];
    practice.players[0].res = { ...emptyBank(), [last.color]: 1 };
    practice.players[1].active = [rival.id];
    practice.players[1].hand = [];
    const used = new Set([...practice.players[0].active, last.id, rival.id]);
    practice.deck = engine.TUTORIAL_CARDS.map((c) => c.id).filter((id) => !used.has(id));
    practice.discard = [];
    practice.phase = "play";
    practice.turn = 5;
    delete practice.tutorialLesson;
    const makeTutorial = vi.spyOn(engine, "newTutorial").mockReturnValueOnce(practice);
    try {
      start();
      click('[data-action="tutorial"]');
      click(`#v-hand [data-action="inspect"][data-id="${last.id}"]`);
      click(`[data-action="activate"][data-id="${last.id}"]`);
      expect(text(".v-achievement-toast")).toContain("Baby Steps");
      expect(JSON.parse(localStorage.getItem(ACHIEVEMENT_KEY) ?? "{}")).toEqual({
        earned: ["brutal", "baby-steps"],
        winStreak: 9,
      });
      expect(localStorage.getItem(SAVE_KEY)).toBe(standardSave);
      for (let i = 0; i < 40 && !shown("#v-lobby"); i++) vi.advanceTimersByTime(200);
      expect(text("#v-lobby")).toContain("Baby Steps");
    } finally {
      makeTutorial.mockRestore();
    }
  });

  it("shows the victory screen and records achievements once", () => {
    // Eleven businesses in play and the twelfth, which completes Trailer Park, affordable in hand.
    const last = card(8);
    const game = dealt(1, 0);
    game.phase = "play";
    game.turn = 9;
    game.players[0].active = [0, 1, 2, 3, 4, 5, 6, 7, 24, 25, 26];
    game.players[0].hand = [last.id];
    game.players[0].res = emptyBank();
    for (const color of activationCost(last)) game.players[0].res[color === "Any" ? "Green" : color]++;
    game.players[1].active = [22];
    game.players[1].hand = [];
    game.discard = [];
    const used = new Set([...game.players[0].active, last.id, 22]);
    game.deck = CARDS.map((c) => c.id).filter((id) => !used.has(id));
    saveSession(localStorage, { ...newSession(game), victoryWarnings: [true, false] });

    start();
    click('[data-action="resume"]');
    click(`#v-hand [data-action="inspect"][data-id="${last.id}"]`);
    click(`[data-action="activate"][data-id="${last.id}"]`);
    for (let i = 0; i < 40 && !shown("#v-lobby"); i++) vi.advanceTimersByTime(200);

    expect(shown("#v-lobby")).toBe(true);
    expect(text("#v-lobby h1")).toBe("VICTORY");
    const record = JSON.parse(localStorage.getItem(ACHIEVEMENT_KEY) ?? "{}");
    expect(record.winStreak).toBe(1);
    expect(record.earned).toEqual(
      expect.arrayContaining(["crew-The Docks", "crew-Club Circuit", "crew-Trailer Park", "clean-hands"]),
    );
    expect(text("#v-lobby")).toContain("unlocked");
    expect(text(".v-achievement-toast")).toContain("Unhostile Takeover");

    // Coming back to the finished game does not count the win twice.
    start();
    expect(find('[data-action="resume"]')).toBeNull();
    expect(JSON.parse(localStorage.getItem(ACHIEVEMENT_KEY) ?? "{}").winStreak).toBe(1);
  });
});

describe("decision panels", () => {
  /** Resumes a hand-built position: the human to act on turn 5. */
  function resumeAt(
    zones: {
      active?: number[];
      hand?: number[];
      rival?: number[];
      res?: Partial<GameState["players"][0]["res"]>;
    },
    phase: GameState["phase"] = "play",
  ): void {
    const game = dealt(1, 0);
    game.phase = phase;
    if (phase === "legit_cash") game.pendingLegitCash = { who: 0, drawnId: zones.hand![0]! };
    game.turn = 5;
    game.players[0].active = zones.active ?? [0];
    game.players[0].hand = zones.hand ?? [];
    game.players[0].res = { ...emptyBank(), ...zones.res };
    game.players[1].active = zones.rival ?? [22, 12];
    game.players[1].hand = [];
    game.discard = [];
    const used = new Set(game.players.flatMap((p) => [...p.active, ...p.hand]));
    game.deck = CARDS.map((c) => c.id).filter((id) => !used.has(id));
    saveSession(localStorage, newSession(game));
    start();
    click('[data-action="resume"]');
  }
  const savedGame = (): GameState => {
    const saved = loadSession(localStorage);
    if (saved.status !== "ok") throw new Error("no save");
    return saved.session.game;
  };

  it("trades four of one resource for one of another", () => {
    resumeAt({ res: { Green: 4 } });
    click("#v-trade");
    click('[data-action="trade-from"][data-color="Green"]');
    click('[data-action="trade-to"][data-color="Blue"]');
    click('[data-action="trade-confirm"]');
    expect(savedGame().players[0].res).toMatchObject({ Green: 0, Blue: 1 });
  });

  it("cashes a card from the hand", () => {
    resumeAt({ hand: [9] });
    click('#v-hand [data-action="inspect"][data-id="9"]');
    click('#v-decision [data-action="cash"][data-id="9"]');
    click(`[data-action="cash-confirm"][data-color="${card(9).color}"]`);
    const game = savedGame();
    expect(game.players[0].hand).toEqual([]);
    expect(game.discard).toContain(9);
    expect(game.players[0].res[card(9).color]).toBe(1);
  });

  it("lets Club Circuit choose the same resource twice when cashing an inactive legit business", () => {
    resumeAt({ active: [3, 4, 5], hand: [24] });
    click('#v-hand [data-action="inspect"][data-id="24"]');
    click('#v-decision [data-action="cash"][data-id="24"]');
    const choices = [...document.querySelectorAll<HTMLSelectElement>("#v-decision [data-cash-choice]")];
    expect(choices).toHaveLength(2);
    click('[data-action="cash-confirm"]');
    expect(savedGame().players[0].hand).toContain(24);
    for (const choice of choices) choice.value = "Blue";
    click('[data-action="cash-confirm"]');
    const game = savedGame();
    expect(game.discard).toContain(24);
    expect(game.players[0].res).toMatchObject({ Green: 0, Blue: 2 });
  });

  it("offers two resource choices in Club Circuit's forced legit cash and then trims", () => {
    resumeAt({ active: [3, 4, 5, 24, 25, 26], hand: [27], res: { Green: 9 } }, "legit_cash");
    const picker = document.querySelector(".v-cash-choices")!;
    const choices = [...picker.querySelectorAll<HTMLSelectElement>("[data-cash-choice]")];
    expect(choices).toHaveLength(2);
    choices[0]!.value = "Blue";
    choices[1]!.value = "Purple";
    click('[data-action="legit-cash-confirm"][data-id="27"]');
    const game = savedGame();
    expect(game.discard).toContain(27);
    expect(game.players[0].res).toMatchObject({ Green: 9, Blue: 1, Purple: 1 });
    expect(game.phase).toBe("trim");
  });

  it("asks which resource pays a wild cost", () => {
    resumeAt({ hand: [24], res: { Green: 1, Blue: 1 } });
    click('#v-hand [data-action="inspect"][data-id="24"]');
    click('#v-decision [data-action="activate"][data-id="24"]');
    expect(savedGame().players[0].active).not.toContain(24);
    click('[data-action="generic-pick"][data-color="Blue"]');
    click('[data-action="generic-confirm"]');
    const game = savedGame();
    expect(game.players[0].active).toContain(24);
    expect(game.players[0].res).toMatchObject({ Green: 0, Blue: 0 });
  });

  it("uses an operator on a rival distributor and waits for OK on the result", () => {
    resumeAt({ active: [0, 30], res: { Green: 3, Blue: 3, Black: 2, Yellow: 2 } });
    click('#v-operators [data-action="operator"][data-id="30"]');
    click('#v-decision [data-action="target"][data-id="22"]');
    click('[data-action="operator-confirm"]');

    // The action is stored at once; the board waits on the result panel.
    expect(savedGame().players[1].active).toEqual([12]);
    expect(savedGame().discard).toContain(22);
    const saved = loadSession(localStorage);
    expect(saved.status === "ok" && saved.session.usedOperator).toBe(true);
    expect(text(".v-achievement-toast")).toBe("");
    expect(shown("#v-operator-fx")).toBe(true);
    for (let i = 0; i < 40 && !find('[data-action="operator-ok"]:not([disabled])'); i++)
      vi.advanceTimersByTime(200);
    expect(find('[data-action="operator-ok"].v-tutorial-focus')).toBeNull();
    click('[data-action="operator-ok"]');
    expect(shown("#v-operator-fx")).toBe(false);
    expect(text("#v-end .v-desktop-word")).toBe("End turn");
  });

  it("refuses an operator the player cannot pay for and says why", () => {
    resumeAt({ active: [0, 30] });
    click('#v-operators [data-action="operator"][data-id="30"]');
    const target = find('#v-decision [data-action="target"][data-id="22"]') as HTMLButtonElement | null;
    if (target && !target.disabled) {
      target.click();
      const confirm = find('[data-action="operator-confirm"]') as HTMLButtonElement | null;
      if (confirm && !confirm.disabled) confirm.click();
    }
    expect(savedGame().players[1].active).toEqual([22, 12]);
    const saved = loadSession(localStorage);
    expect(saved.status === "ok" && saved.session.usedOperator).toBe(false);
    expect(text("#v-decision") + text("#v-message")).toMatch(/need|afford|pay/i);
  });

  it("makes the player trim down to the resource limit", () => {
    resumeAt({ res: { Green: 7, Blue: 5 } }, "trim");
    expect(find("#v-end")?.getAttribute("aria-label")).toBe("Keep 10 resources");
    click('[data-action="trim"][data-color="Green"]');
    expect(savedGame().phase).toBe("trim");
    click('[data-action="trim"][data-color="Blue"]');
    expect(savedGame().phase).toBe("play");
    expect(savedGame().players[0].res).toMatchObject({ Green: 6, Blue: 4 });
    expect(text("#v-end .v-desktop-word")).toBe("End turn");
  });
});

it("shows and allows free operator activation with The Burbs", () => {
  const game = dealt(7, 0);
  game.phase = "play";
  game.players[0].active = [9, 10, 11];
  game.players[0].hand = [30];
  game.players[0].res = emptyBank();
  game.players[1].active = [3];
  game.players[1].hand = [];
  game.deck = CARDS.map((c) => c.id).filter((id) => ![3, 9, 10, 11, 30].includes(id));
  saveSession(localStorage, newSession(game));

  start();
  click('[data-action="resume"]');
  expect(
    [...document.querySelectorAll("#v-hand .v-cost-line .v-desktop-word")]
      .map((node) => node.textContent)
      .join(""),
  ).toBe("Activate free");
  click('[data-action="activate"][data-id="30"]');
  expect(find('#v-operators [data-id="30"]')).not.toBeNull();
});

it("starts the three-color tutorial from the main menu without replacing a saved game", () => {
  saveSession(localStorage, newSession(dealt(9, 0)));
  const before = localStorage.getItem(SAVE_KEY);
  start();
  const buttons = [...document.querySelectorAll("#v-lobby .v-lobby-actions button")];
  expect(buttons.slice(0, 2).map((b) => b.textContent)).toEqual(["New game", "Tutorial"]);
  click('[data-action="tutorial"]');
  expect(text("#v-game-mode")).toContain("Tutorial");
  expect(find('[role="progressbar"][aria-label="You: distributors"]')?.getAttribute("aria-valuemax")).toBe(
    "6",
  );
  expect(document.querySelectorAll("#v-resources .v-resource")).toHaveLength(3);
  expect(text("#v-resources")).not.toContain("Tar");
  expect(find("#v-end.v-tutorial-focus")).not.toBeNull();
  click("#v-end");
  expect(find('#v-hand [data-action="activate"].v-tutorial-focus')).not.toBeNull();
  expect((find("#v-draw") as HTMLButtonElement).disabled).toBe(true);
  expect((find("#v-end") as HTMLButtonElement).disabled).toBe(true);
  expect(document.querySelectorAll('#v-hand [data-action="cash"]:enabled')).toHaveLength(0);
  const practice = newTutorial(7);
  const starterColor = card(practice.players[0].active[0]!).color;
  const matching = practice.players[0].hand.find((id) => card(id).color === starterColor)!;
  click(`#v-hand [data-action="activate"][data-id="${matching}"]`);
  expect(text('[role="progressbar"][aria-label="You: distributors"] strong')).toBe("2/6");
  expect(find("#v-end.v-tutorial-focus")).not.toBeNull();
  click("#v-end");
  untilPlayerTurn();
  expect(find("#v-draw.v-tutorial-focus")).not.toBeNull();
  const handBefore = handIds().length;
  click("#v-draw");
  expect(find('[data-action="draw-confirm"].v-tutorial-focus')).not.toBeNull();
  click('[data-action="draw-confirm"]');
  expect(handIds()).toHaveLength(handBefore + 1);
  expect(find("#v-tutorial-done[open]")).toBeNull();
  expect(text("#v-tutorial-tip-title")).toContain("Cash a distributor");
  const lesson = practice.tutorialLesson!;
  expect(handIds()).toContain(lesson.activateId);
  click(`#v-hand [data-action="cash"][data-id="${lesson.cashId}"].v-tutorial-focus`);
  click('[data-action="cash-confirm"].v-tutorial-focus');
  expect(handIds()).not.toContain(lesson.cashId);
  expect(text("#v-tutorial-tip-title")).toContain("third business");
  click(`#v-hand [data-action="activate"][data-id="${lesson.activateId}"].v-tutorial-focus`);
  expect(text('[role="progressbar"][aria-label="You: distributors"] strong')).toBe("3/6");
  expect(find("#v-tutorial-done[open]")).toBeNull();
  click("#v-end.v-tutorial-focus");
  untilPlayerTurn();
  expect(text("#v-tutorial-tip-title")).toContain("Activate an operator");
  click(`#v-hand [data-action="activate"][data-id="${lesson.operatorId}"].v-tutorial-focus`);
  click('#v-operators [data-action="operator"].v-tutorial-focus');
  click(`[data-action="target"][data-id="${lesson.targetId}"].v-tutorial-focus`);
  click('[data-action="operator-confirm"].v-tutorial-focus');
  const ok = find("#v-fx-ok") as HTMLButtonElement;
  expect(ok.disabled).toBe(true);
  expect(ok.classList.contains("v-tutorial-focus")).toBe(false);
  for (let i = 0; i < 40 && ok.disabled; i++) vi.advanceTimersByTime(200);
  click('[data-action="operator-ok"].v-tutorial-focus');
  expect(text("#v-tutorial-tip-title")).toContain("Buy a legit business");
  click(`#v-hand [data-action="activate"][data-id="${lesson.legitId}"].v-tutorial-focus`);
  click('[data-action="generic-pick"].v-tutorial-focus');
  click('[data-action="generic-confirm"].v-tutorial-focus');
  expect(text('[role="progressbar"][aria-label="You: distributors"] strong')).toBe("3/6");
  expect(find("#v-tutorial-done[open]")).not.toBeNull();
  expect(shown("#v-tutorial-tip")).toBe(false);
  click('[data-action="tutorial-continue"]');
  expect(localStorage.getItem(SAVE_KEY)).toBe(before);
  expect(shown("#v-game-board")).toBe(true);
  expect(find(".v-tutorial-focus")).toBeNull();
  click('#v-game-board [data-action="main-menu"]');
  click('[data-action="resume"]');
  expect(text("#v-game-mode")).toBe("36-card base game");
  expect(document.querySelectorAll("#v-resources .v-resource")).toHaveLength(6);
  expect(localStorage.getItem(ACHIEVEMENT_KEY)).toBeNull();
});

it("decorates complete card names with the current symbols and escapes other text", () => {
  const rendered = document.createElement("p");
  rendered.innerHTML = textWithCards(
    "<b>Simone Mercer</b> steals Clover Gaines near Records & Games. Not Clinics.",
  );
  expect(rendered.textContent).toBe(
    "<b>Simone Mercer</b> steals Clover Gaines near Records & Games. Not Clinics.",
  );
  expect(rendered.querySelector("b")).toBeNull();
  expect(
    [...rendered.querySelectorAll("[data-card-identity]")].map((node) =>
      node.getAttribute("data-card-identity"),
    ),
  ).toEqual(["35", "8", "24"]);
  expect(rendered.querySelector('[data-card-identity="35"] [data-operator-effect="buy"]')).not.toBeNull();
  expect(rendered.querySelector('[data-card-identity="8"] .v-crew-mark')).not.toBeNull();
  expect(
    rendered.querySelector('[data-card-identity="24"] .v-card-kind[aria-label="Legit business"]'),
  ).not.toBeNull();
});
