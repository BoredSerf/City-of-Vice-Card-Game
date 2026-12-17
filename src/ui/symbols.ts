import { CREW_NAMES, gameColors, resourceName } from "../engine/index.ts";
import type { GameState } from "../engine/index.ts";
import { crewMark, escapeHTML, mark, OPERATOR_EFFECTS, suit } from "./html.ts";
import type { PhoneMark } from "./html.ts";

type Entry = readonly [art: string, label: string, description?: string];

function group(label: string, entries: readonly Entry[]): string {
  return (
    '<section class="v-symbol-group"><h3>' +
    escapeHTML(label) +
    "</h3><ul>" +
    entries
      .map(
        ([art, name, description]) =>
          '<li><span class="v-symbol-art" aria-hidden="true">' +
          art +
          "</span><span><strong>" +
          escapeHTML(name) +
          "</strong>" +
          (description ? "<small>" + escapeHTML(description) + "</small>" : "") +
          "</span></li>",
      )
      .join("") +
    "</ul></section>"
  );
}

const action = (icon: PhoneMark, label: string, description?: string): Entry => [
  mark(icon),
  label,
  description,
];

export function symbolLegend(game: GameState): string {
  const resources: Entry[] = gameColors(game).map((color) => [suit(color), resourceName(color)]);
  // A cost can accept any of the resources in this match. This is not a seventh resource.
  resources.push([mark("any"), "Any", "Any resource"]);
  return (
    group("Resources", resources) +
    group("Cards & status", [
      action("dealer", "Distributor", "Earns resources"),
      action("board", "Legit business", "Opens slots"),
      action("operator", "Operator", "One-time ability"),
    ]) +
    group("Operator effects", [
      action(OPERATOR_EFFECTS.kill.icon, OPERATOR_EFFECTS.kill.name, "Kill a distributor"),
      ...(game.tutorial
        ? []
        : [
            action(OPERATOR_EFFECTS.coerce.icon, OPERATOR_EFFECTS.coerce.name, "Bounce a crew"),
            action(OPERATOR_EFFECTS.buy.icon, OPERATOR_EFFECTS.buy.name, "Steal a distributor"),
          ]),
    ]) +
    group("Moves", [
      action("income", "Collect", "Take income"),
      action("draw", "Draw", "Pay for a card"),
      action("activate", "Activate", "Put a card in play"),
      action("cash", "Cash", "Card for resources"),
      action("discard", "Discard", "Full hand only. No cost or payout."),
      action("trade", "Trade", "Exchange resources"),
      action("swapCards", "Swap", "Swap distributors"),
      action("target", "Targets", "Choose a rival"),
      action("end", "End", "Pass the turn"),
      action("waiting", "Wait", "Rival’s turn"),
    ]) +
    group("Tabs", [
      action("hand", "Hand"),
      action("cityBlocks", "Board"),
      action("operator", "Operators"),
      action("tools", "Tools"),
    ]) +
    (game.tutorial
      ? ""
      : group("Crews", [
          ...CREW_NAMES.map((crew): Entry => [crewMark(crew), crew]),
          ["✓", "Complete", "Crew bonus active"],
        ]))
  );
}
