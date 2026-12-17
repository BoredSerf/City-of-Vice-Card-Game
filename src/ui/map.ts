/** A schematic atlas of the existing card locations. Only active cards reveal controller. */
import { CARDS, TUTORIAL_CARDS } from "../engine/index.ts";
import type { Card, GameState, Side } from "../engine/index.ts";
import { crewMark, escapeHTML, mark, suit } from "./html.ts";

const DISTRICTS = [
  { crew: "Hill Country", column: 1, row: 1, legit: [26, 28] },
  { crew: "The Burbs", column: 2, row: 1, legit: [29] },
  { crew: "Trailer Park", column: 3, row: 1, legit: [] },
  { crew: "Pipeline", column: 4, row: 1, legit: [25] },
  { crew: "Arts District", column: 1, row: 2, legit: [24] },
  { crew: "Night Shift", column: 2, row: 2, legit: [] },
  { crew: "Club Circuit", column: 3, row: 2, legit: [27] },
  { crew: "The Docks", column: 4, row: 2, legit: [] },
] as const;
export const ALL_MAP_SITES = DISTRICTS.length;

const FAIRWAY =
  '<svg class="v-map-streets" viewBox="0 0 480 192" preserveAspectRatio="none" aria-hidden="true">' +
  '<path class="v-map-water" d="M480 65q-36 5-34 23t-24 29q-19 9-14 21t-27 16l-38 10q-9 4-5 10l13 18h129z"/>' +
  '<path class="v-map-blocks" d="M5 5h101v74H5zm130 0h94v74h-94zm119 0h90v74h-90zm113 0h102v64H367zM5 111h101v76H5zm130 0h94v76h-94zm119 0h90v60h-90zm113 0h51v41h-51z"/>' +
  '<path class="v-map-roads" d="M0 95h437l31 10M118 0v192M242 0v192M355 0v160M0 11l27 26M58 192l19-17M274 192l15-16h53m76 16-4-34m31 25-10-32M458 130l22 3"/>' +
  "</svg>";

type Owner = "you" | "rival" | "unclaimed";
const owners: Record<Owner, { title: string; shown: string }> = {
  you: { title: "You", shown: "◆" },
  rival: { title: "Rival", shown: "●" },
  unclaimed: { title: "Unclaimed", shown: "○" },
};

function ownerMark(owner: Owner): string {
  const { title, shown } = owners[owner];
  return (
    '<span class="v-map-owner" data-map-owner="' +
    owner +
    '"><span aria-hidden="true">' +
    shown +
    "</span> " +
    title +
    "</span>"
  );
}

function site(c: Card, owner: Owner, dead: boolean): string {
  const hasLocation = c.type === "illegal";
  const detail = hasLocation ? c.name : c.type === "operator" ? c.biz : "";
  return (
    '<li class="v-map-site" data-map-card="' +
    c.id +
    '">' +
    '<span class="v-map-site-suit">' +
    suit(c.color) +
    "</span>" +
    '<span class="v-map-site-name"><strong>' +
    escapeHTML(hasLocation ? c.biz : c.name) +
    "</strong>" +
    (detail ? "<small>" + escapeHTML(detail) + "</small>" : "") +
    (dead ? "<small>Zombie</small>" : "") +
    "</span>" +
    ownerMark(owner) +
    "</li>"
  );
}

export function mapView(game: GameState, selected: number): string {
  const active = new Map<number, Side>();
  for (const side of [0, 1] as const) for (const id of game.players[side].active) active.set(id, side);
  const mapCards = game.tutorial ? TUTORIAL_CARDS : CARDS;
  const zombies =
    "zombieIds" in game && Array.isArray(game.zombieIds) ? new Set<number>(game.zombieIds) : null;
  const owner = (id: number): Owner => {
    const side = active.get(id);
    return side === 0 ? "you" : side === 1 ? "rival" : "unclaimed";
  };
  const districts = DISTRICTS.map((d) => ({
    ...d,
    sites: mapCards.filter((c) => c.crew === d.crew || (d.legit as readonly number[]).includes(c.id)),
  }));
  const districtControls = districts
    .map((d, index) => {
      const counts = { you: 0, rival: 0, unclaimed: 0 };
      for (const c of d.sites) counts[owner(c.id)]++;
      return (
        '<button type="button" class="v-map-district" style="grid-area:' +
        d.row +
        " / " +
        d.column +
        '" aria-pressed="' +
        (index === selected) +
        '" aria-controls="v-map-sites" aria-label="' +
        escapeHTML(
          d.crew + " · You: " + counts.you + ", Rival: " + counts.rival + ", Unclaimed: " + counts.unclaimed,
        ) +
        '" data-action="map-district" data-id="' +
        index +
        '">' +
        crewMark(d.crew) +
        "<strong>" +
        escapeHTML(d.crew) +
        '</strong><span class="v-map-counts" aria-hidden="true">' +
        '<span data-map-owner="you">◆ ' +
        counts.you +
        '</span><span data-map-owner="rival">● ' +
        counts.rival +
        "</span></span></button>"
      );
    })
    .join("");
  const chosen = districts[selected];
  const shown = chosen ? [chosen] : districts;
  const lists = shown
    .map(
      (d) =>
        "<section><h3>" +
        crewMark(d.crew) +
        escapeHTML(d.crew) +
        "</h3><ul>" +
        (d.sites.length
          ? d.sites.map((c) => site(c, owner(c.id), zombies?.has(c.id) === true)).join("")
          : '<li class="v-map-empty">No sites in this match.</li>') +
        "</ul></section>",
    )
    .join("");
  const operators = mapCards.filter((c) => c.type === "operator" && active.has(c.id));
  return (
    '<div class="v-map-heading"><h2 id="v-city-map-title">City map</h2><span>' +
    (game.tutorial ? "Practice match" : "Live control") +
    '</span></div><div class="v-map-key" aria-label="Control legend">' +
    ownerMark("you") +
    ownerMark("rival") +
    ownerMark("unclaimed") +
    '</div><div class="v-map-grid" aria-label="Schematic of the eight crew districts">' +
    FAIRWAY +
    districtControls +
    '</div><div class="v-map-subhead"><p>' +
    (chosen ? "Sites in " + escapeHTML(chosen.crew) : "All districts") +
    '</p><button type="button" class="v-button" data-action="map-district" data-id="' +
    ALL_MAP_SITES +
    '" aria-controls="v-map-sites" aria-pressed="' +
    !chosen +
    '">All sites</button></div>' +
    '<div class="v-map-site-lists" id="v-map-sites">' +
    lists +
    "</div>" +
    (operators.length
      ? '<section class="v-map-operators"><h3>' +
        mark("operator") +
        "Active operators</h3><ul>" +
        operators.map((c) => site(c, owner(c.id), false)).join("") +
        "</ul></section>"
      : "")
  );
}
