/** Everything shown instead of the board: menu, opening choice, rules, achievements, outcome. */
import { CREW_BONUSES, CREW_NAMES, crewMembers, resourceName } from "../engine/index.ts";
import { ACHIEVEMENTS, recordOutcome, saveAchievements } from "../app/achievements.ts";
import type { Achievement } from "../app/achievements.ts";
import type { Session } from "../app/storage.ts";
import loseArt from "./art/lose.webp";
import menuArt from "./art/menu.webp";
import winArt from "./art/win.webp";
import { el } from "./context.ts";
import type { Ui } from "./context.ts";
import {
  crewMark,
  colorStyle,
  escapeHTML,
  inlineToken,
  mark,
  OPERATOR_EFFECTS,
  phoneOnly,
  portrait,
  suit,
} from "./html.ts";

const crewBonusReference = (): string =>
  '<section class="v-rules-bonuses"><h2>Crew bonuses</h2><div class="v-rules-bonus-grid">' +
  CREW_NAMES.map(
    (crew) =>
      '<div class="v-rules-bonus"><strong>' +
      escapeHTML(crew) +
      "</strong><span>" +
      escapeHTML(CREW_BONUSES[crew]) +
      "</span></div>",
  ).join("") +
  "</div></section>";

/** Counts a finished game towards achievements, once. */
export function recordAchievements(ui: Ui, session: Session): void {
  if (session.game.tutorial || session.game.winner === null || session.achievementsRecorded) return;
  session.achievementsRecorded = true;
  const { record, unlocked } = recordOutcome(ui.achievements, session.game);
  ui.achievements = record;
  saveAchievements(ui.storage, record);
  session.newAchievements = unlocked;
}

function rulesPage(ui: Ui): string {
  const rules = el(ui, "v-standard-rules");
  return (
    '<div class="v-rules-page"><div class="v-rules-page-head"><h1>Rules</h1><button type="button" class="v-button v-dark-button" data-action="main-menu">Main menu</button></div><div class="v-rules">' +
    (rules ? rules.innerHTML : "") +
    "</div>" +
    crewBonusReference() +
    "</div>"
  );
}

function achievementBadge({ badge }: Achievement): string {
  switch (badge.kind) {
    case "elimination":
      return mark(OPERATOR_EFFECTS.kill.icon);
    case "streak":
      return mark("trophy");
    case "crew":
      return crewMark(badge.crew);
    case "resource":
      return suit(badge.color);
  }
}

function achievementsPage(ui: Ui): string {
  const earned = new Set(ui.achievements.earned);
  return (
    '<div class="v-achievements-page"><div class="v-achievements-head"><h1>Achievements</h1><button type="button" class="v-button v-dark-button" data-action="main-menu">Main menu</button></div><p class="v-achievements-intro">' +
    earned.size +
    " of " +
    ACHIEVEMENTS.length +
    " earned · Current win streak: " +
    ui.achievements.winStreak +
    ' / 10</p><div class="v-achievement-grid">' +
    ACHIEVEMENTS.map(
      (a) =>
        '<article class="v-achievement' +
        (earned.has(a.id) ? " is-earned" : "") +
        '"><span class="v-achievement-icon" aria-hidden="true">' +
        achievementBadge(a) +
        "</span><div><strong>" +
        escapeHTML(a.name) +
        '</strong><span class="v-secondary">' +
        (earned.has(a.id) ? "Earned" : "Locked") +
        "</span><p>" +
        escapeHTML(a.description) +
        "</p></div></article>",
    ).join("") +
    "</div></div>"
  );
}

function openingPage(): string {
  return (
    '<div class="v-lobby-copy"><h1>Choose your first business partner</h1></div><div class="v-opening-grid">' +
    CREW_NAMES.map(
      (crew) =>
        '<section class="v-opening-crew"><header class="v-opening-crew-head"><h2>' +
        crewMark(crew) +
        escapeHTML(crew) +
        '</h2><p class="v-desktop-word"><strong>Bonus with all 3 crew members active:</strong> ' +
        escapeHTML(CREW_BONUSES[crew]) +
        '</p><details class="v-phone-only v-opening-bonus-tip"><summary aria-label="Crew bonus: ' +
        escapeHTML(crew) +
        '">Crew bonus<span aria-hidden="true">⌄</span></summary><p><strong>With all 3 crew members active:</strong> ' +
        escapeHTML(CREW_BONUSES[crew]) +
        '</p></details></header><div class="v-opening-members">' +
        crewMembers(crew)
          .map(
            (c) =>
              '<button type="button" class="v-opening-choice" style="' +
              colorStyle(c.color) +
              '" data-action="choose-opening" data-id="' +
              c.id +
              '" aria-label="Start with ' +
              escapeHTML(c.name) +
              '">' +
              portrait(c) +
              '<span class="v-opening-caption"><strong>' +
              escapeHTML(c.name) +
              "</strong><span>" +
              inlineToken(c.color, "+1 " + resourceName(c.color)) +
              '<span class="v-desktop-word"> per turn</span></span></span></button>',
          )
          .join("") +
        "</div></section>",
    ).join("") +
    "</div>"
  );
}

function titlePage(ui: Ui): string {
  const session = ui.screen === "outcome" ? ui.session : null;
  const over = session !== null;
  const won = session?.game.winner === 0;
  const violent = session?.game.winReason === "elimination";
  if (session) recordAchievements(ui, session);
  const title = over
    ? violent
      ? won
        ? "Brutal Victory"
        : "Brutal Defeat"
      : won
        ? "VICTORY"
        : "EMPIRE LOST"
    : "City of Vice";
  const tutorial = over && session?.game.tutorial === true;
  const detail = tutorial
    ? won
      ? "You won the practice match. Start a new game to play with the full deck."
      : "Your rival won this practice match. Try again or head to the main menu."
    : over
      ? violent
        ? won
          ? "Your rival has no active distributors remaining."
          : "You have no active distributors remaining."
        : won
          ? "The city is yours. You reached 12 active businesses."
          : "Your rival rules the city with 12 active businesses."
      : "Make deals. Crush rivals. Seize the city.";
  const artAlt = over
    ? won
      ? "A victorious crew celebrates above the city."
      : "The defeated crew waits outside a shuttered business as a car is repossessed."
    : "A panoramic city at dusk with the docks, clubs, trailer park, suburbs, industrial yards, music venues, arts district and rural hills. Six legit businesses line the streets, with tiny figures hinting at the characters.";
  const art =
    '<img class="v-lobby-art" src="' +
    escapeHTML(over ? (won ? winArt : loseArt) : menuArt) +
    '" alt="' +
    artAlt +
    '">';
  const unlockedNames = (session?.newAchievements ?? [])
    .map((id) => ACHIEVEMENTS.find((a) => a.id === id)?.name)
    .filter((name): name is string => !!name)
    .map(escapeHTML);
  const unlocks = unlockedNames.length
    ? "<p>Achievement" +
      (unlockedNames.length === 1 ? "" : "s") +
      " unlocked: " +
      unlockedNames.join(", ") +
      "</p>"
    : "";
  const resumable = !over && ui.session !== null && ui.session.game.winner === null;
  const unreadable =
    !over && ui.savedUnreadable
      ? "<p>A saved game could not be read. Starting a new game will replace it.</p>"
      : "";
  return (
    '<div class="v-ending-art">' +
    art +
    '</div><div class="v-lobby-copy"><h1>' +
    title +
    '</h1><p class="' +
    (over ? "" : "v-desktop-word") +
    '">' +
    detail +
    "</p>" +
    unlocks +
    unreadable +
    '<div class="v-lobby-actions"><button type="button" class="v-button v-primary" data-action="' +
    (tutorial
      ? 'tutorial">Try tutorial again'
      : 'opening">' + (over ? (won ? "Play again" : "Try again") : "New game")) +
    "</button>" +
    (!over
      ? '<button type="button" class="v-button v-dark-button" data-action="tutorial">Tutorial</button>'
      : "") +
    (resumable
      ? '<button type="button" class="v-button v-dark-button" data-action="resume">Resume game</button>'
      : "") +
    (over
      ? '<button type="button" class="v-button v-dark-button" data-action="main-menu">Main menu</button>'
      : '<button type="button" class="v-button v-dark-button" data-action="show-rules">Rules</button><button type="button" class="v-button v-dark-button" data-action="show-achievements">Achievements</button>') +
    "</div></div>"
  );
}

/** Draws the lobby when a lobby screen is showing. Returns false when the board should be drawn instead. */
export function renderLobby(ui: Ui): boolean {
  const lobby = el(ui, "v-lobby");
  const board = el(ui, "v-game-board");
  // The board and the outcome both need a game; without one, fall back to the menu.
  if (!ui.session && (ui.screen === "game" || ui.screen === "outcome")) ui.screen = "menu";
  if (ui.screen === "game" && ui.session?.game.winner != null) ui.screen = "outcome";
  lobby.className =
    ui.screen === "outcome" ? "v-ending" + (ui.session?.game.winner === 1 ? " is-defeat" : "") : "";
  board.hidden = ui.screen !== "game";
  lobby.hidden = ui.screen === "game";
  if (ui.screen === "game") return false;
  lobby.innerHTML =
    ui.screen === "rules"
      ? rulesPage(ui)
      : ui.screen === "achievements"
        ? achievementsPage(ui)
        : ui.screen === "choose"
          ? openingPage()
          : titlePage(ui);
  return true;
}
