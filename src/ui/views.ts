/** Card and crew markup that depends on the current game. */
import {
  gameColors,
  activationCost,
  card,
  cashPayout,
  crewMembers,
  hasCrewBonus,
  isZombie,
  resourceName,
} from "../engine/index.ts";
import type { Card, GameState, Side } from "../engine/index.ts";
import {
  crewMark,
  operatorBadge,
  actionCell,
  colorStyle,
  cardKind,
  phoneLabel,
  phoneOnly,
  mark,
  costTokens,
  escapeHTML,
  inlineToken,
  portrait,
  token,
  typeClass,
  typeLabel,
} from "./html.ts";
import { activationReason, cashReason, discardReason, gateReason, operatorAvailability } from "./reasons.ts";

export type CardZone = "hand" | "active" | "operator";

/** The crew seal on a distributor: how much of its crew `who` has active. */
export function connectionView(game: GameState, c: Card, who: Side = 0): string {
  if (c.type !== "illegal" || game.tutorial) return "";
  const count = crewMembers(c.crew).filter((x) => game.players[who].active.includes(x.id)).length;
  return (
    '<button type="button" class="v-crew-seal ' +
    (count === 3 ? "is-complete" : "") +
    '" data-action="crew" data-id="' +
    c.id +
    '" aria-label="Inspect ' +
    escapeHTML(c.crew) +
    " crew; " +
    count +
    ' of 3 active"><span class="v-crew-symbol" aria-hidden="true">' +
    crewMark(c.crew) +
    '</span><span class="v-crew-title">' +
    escapeHTML(c.crew) +
    '</span><span class="v-crew-count">' +
    (count === 3 ? "Bonus active" : count + "/3") +
    "</span>" +
    phoneOnly(count === 3 ? "✓" : count + "/3") +
    "</button>"
  );
}

/** Where a card is, as far as the human player is allowed to know. */
export function publicLocation(game: GameState, id: number): string {
  if (game.players[0].active.includes(id)) return "Your businesses";
  if (game.players[0].hand.includes(id)) return "Your hand";
  if (game.players[1].active.includes(id)) return "Rival’s businesses";
  if (game.discard.includes(id)) return isZombie(game, id) ? "Zombie · Discard pile" : "Discard pile";
  return "Unknown";
}

export function cardView(game: GameState, id: number, zone: CardZone = "hand", who: Side = 0): string {
  const c = card(id);
  const mini = zone === "active";
  const benefit =
    c.type === "illegal"
      ? inlineToken(c.color, "+1 " + resourceName(c.color)) + '<span class="v-desktop-word"> / turn</span>'
      : c.type === "legit"
        ? hasCrewBonus(game.players[who], "Arts District")
          ? '<span class="v-desktop-word">Required for expansion victory</span>' + phoneOnly(mark("board"))
          : '<span class="v-desktop-word">+3 distributor slots</span>' + phoneOnly(mark("board") + " +3")
        : operatorBadge(c, true);
  let content =
    '<div class="v-type-strip"><span class="v-desktop-word v-kind-name"><span aria-hidden="true">' +
    cardKind(c) +
    "</span>" +
    typeLabel(c) +
    "</span>" +
    phoneOnly(cardKind(c)) +
    token(c.color) +
    "</div>";
  content +=
    '<button type="button" class="v-card-head" data-action="inspect" data-id="' +
    id +
    '" aria-label="Inspect ' +
    escapeHTML(c.name) +
    (isZombie(game, id) ? ", zombie" : "") +
    '">';
  if (mini)
    content +=
      portrait(c, isZombie(game, c.id)) +
      '<span class="v-mini-info"><strong>' +
      escapeHTML(c.name) +
      "</strong><span>" +
      benefit +
      "</span></span>";
  else
    content +=
      '<span class="v-namebar">' +
      escapeHTML(c.name) +
      (zone === "operator" ? phoneOnly(operatorBadge(c)) : "") +
      "</span>" +
      portrait(c, isZombie(game, c.id)) +
      '<span class="v-biz">' +
      escapeHTML(c.biz) +
      "</span>";
  content += "</button>";
  if (!mini)
    content +=
      '<div class="v-paper"><span class="v-benefit">' +
      benefit +
      '</span><span class="v-cost-line" title="Activation cost"><span class="v-desktop-word">Activate </span>' +
      (activationCost(c, game.players[who]).length ? costTokens(c.cost) : phoneLabel("free", "activate", 0)) +
      "</span>" +
      (c.type === "operator"
        ? '<span class="v-secondary">Then pay ' +
          (c.ability === "buy" ? "2 ×" : "1 ×") +
          " target’s cost</span>"
        : "") +
      "</div>";
  content += connectionView(game, c, who);
  if (c.type === "legit") content += '<div class="v-protected">Protected from all operators</div>';
  if (zone === "hand")
    content +=
      '<div class="v-card-actions">' +
      actionCell(
        "activate",
        id,
        phoneLabel("Activate", "activate", undefined, "Activate"),
        activationReason(game, c),
        true,
      ) +
      actionCell(
        "cash",
        id,
        phoneLabel("Cash", "cash", undefined, "Cash") +
          '<span class="v-full-cash-label"> · ' +
          (c.type === "legit"
            ? inlineToken("Any", "1 Any")
            : inlineToken(c.color, "1 " + resourceName(c.color))) +
          "</span>",
        cashReason(game, c),
      ) +
      actionCell("discard", id, phoneLabel("Discard", "discard", undefined, "Discard"), discardReason(game)) +
      "</div>";
  if (zone === "operator")
    content +=
      '<div class="v-card-actions v-single-action">' +
      actionCell(
        "operator",
        id,
        phoneLabel("See Targets", "target", undefined, "Targets"),
        gateReason(game),
        true,
      ) +
      '<span class="v-action-help">' +
      escapeHTML(operatorAvailability(game, c)) +
      "</span></div>";
  return (
    '<article class="v-character ' +
    typeClass(c) +
    (mini ? " v-minicard" : "") +
    '" data-card-id="' +
    id +
    '" data-owner="' +
    who +
    '" style="' +
    colorStyle(c.type === "operator" ? "Operator" : c.color) +
    '">' +
    content +
    "</article>"
  );
}

/** Club Circuit's two independent resource choices, including repeats. */
export function cashResourcePicker(
  game: GameState,
  id: number,
  action: "cash-confirm" | "legit-cash-confirm",
): string {
  const options =
    '<option value="">Choose a resource</option>' +
    gameColors(game)
      .map((color) => '<option value="' + color + '">' + resourceName(color) + "</option>")
      .join("");
  return (
    '<div class="v-choice-row v-cash-choices">' +
    "<label>First resource <select data-cash-choice>" +
    options +
    "</select></label>" +
    "<label>Second resource <select data-cash-choice>" +
    options +
    "</select></label>" +
    '<button type="button" class="v-button v-primary" data-action="' +
    action +
    '" data-id="' +
    id +
    '">Cash for two resources</button></div>'
  );
}

/** A legit business in the forced "cash one legit business" decision. */
export function forcedLegitCardView(game: GameState, id: number): string {
  const c = card(id);
  let content =
    '<div class="v-type-strip"><span class="v-desktop-word v-kind-name"><span aria-hidden="true">' +
    cardKind(c) +
    "</span>" +
    typeLabel(c) +
    "</span>" +
    phoneOnly(cardKind(c)) +
    token(c.color) +
    "</div>";
  content +=
    '<div class="v-card-head"><span class="v-namebar">' +
    escapeHTML(c.name) +
    "</span>" +
    portrait(c, isZombie(game, c.id)) +
    '<span class="v-biz">' +
    escapeHTML(c.biz) +
    "</span></div>";
  content +=
    '<div class="v-paper"><span class="v-benefit">+3 distributor slots</span><span class="v-cost-line">Activate ' +
    costTokens(c.cost) +
    "</span></div>";
  content += '<div class="v-protected">Protected from all operators</div>';
  content +=
    cashPayout(game.players[0], c) === 2
      ? '<div class="v-card-actions">' + cashResourcePicker(game, id, "legit-cash-confirm") + "</div>"
      : '<div class="v-card-actions"><strong>Cash for one resource</strong><div class="v-choice-row">' +
        gameColors(game)
          .map(
            (color) =>
              '<button type="button" class="v-button" data-action="legit-cash-confirm" data-id="' +
              id +
              '" data-color="' +
              color +
              '" aria-label="Cash ' +
              escapeHTML(c.name) +
              " for 1 " +
              resourceName(color) +
              '">' +
              inlineToken(color, "1 " + resourceName(color)) +
              "</button>",
          )
          .join("") +
        "</div></div>";
  return (
    '<article class="v-character ' +
    typeClass(c) +
    '" data-card-id="' +
    id +
    '" data-owner="0" style="' +
    colorStyle(c.color) +
    '">' +
    content +
    "</article>"
  );
}

export function crewCards(game: GameState, crew: string): string {
  return (
    '<div class="v-crew-members">' +
    crewMembers(crew)
      .map(
        (c) =>
          '<button type="button" class="v-crew-member" data-action="inspect" data-id="' +
          c.id +
          '">' +
          portrait(c, isZombie(game, c.id)) +
          "<span><strong>" +
          escapeHTML(c.name) +
          "</strong>" +
          token(c.color) +
          '<span class="v-location-state">' +
          publicLocation(game, c.id) +
          "</span></span></button>",
      )
      .join("") +
    "</div>"
  );
}
