/** Markup primitives shared by every screen. None of them read game state. */
import { CARDS, CREW_NAMES, card, COLORS, FARM_CREW, RUST_BELT, resourceName } from "../engine/index.ts";
import type { Card, CostColor } from "../engine/index.ts";
import { CARD_SHEETS, LEON_ART, fullArt, undeadArt } from "./art.ts";

export type Swatch = CostColor | "Operator";

export const COLOR_VALUES: Readonly<Record<Swatch, string>> = {
  Green: "#39774e",
  Blue: "#266db3",
  Black: "#252727",
  White: "#eee9d9",
  Yellow: "#dfbd3c",
  Purple: "#82529c",
  Any: "#9a917d",
  Operator: "#a62e29",
};

const CREW_MARKS: Readonly<Record<string, string>> = {
  "The Docks":
    '<path d="M12 7v13m-3-9h6M4 14c0 4 4 6 8 6s8-2 8-6M4 14l3 2m13-2-3 2"/><circle cx="12" cy="5" r="2"/>',
  "Club Circuit":
    '<path d="M12 3v3M5 13h14M12 6c-4 3-4 11 0 14m0-14c4 3 4 11 0 14"/><circle cx="12" cy="13" r="7"/>',
  "Trailer Park":
    '<g stroke-width="1.5"><path d="M2.7 15.6V10A5 5 0 0 1 7.8 5h7.9a5 5 0 0 1 5 5v5.6H15m-4.4 0H2.7m18 0 2.2 1.2M5.9 8.5h4.7v3.4H5.9zm8.2 0h3.3v5h-3.3Z"/><circle cx="12.8" cy="16.3" r="2.2"/></g>',
  "The Burbs":
    '<g stroke-width="1.5"><path d="M3 15V8.4a3 3 0 0 1 3-3h8.5V11h3V5.4h1.2A3.3 3.3 0 0 1 22 8.7V15h-7.7v6.6h-2.8V15Z" fill="currentColor" stroke="none"/><path d="M16 9.5V2.3l4.8 1.5L16 5.6"/></g>',
  [RUST_BELT]:
    '<path d="M21 4.5 17.5 8 15 5.5 18.5 2a6 6 0 0 0-7.6 7L3.5 16.5a2.8 2.8 0 0 0 4 4L15 13a6 6 0 0 0 6-8.5Z"/>',
  "Night Shift":
    '<path d="M6.5 2.2 7.6 4.6 10 5.7 7.6 6.8 6.5 9.2 5.4 6.8 3 5.7l2.4-1.1Zm10.1.5.8 1.7 1.7.8-1.7.8-.8 1.7-.8-1.7-1.7-.8 1.7-.8Z" fill="currentColor" stroke="none"/><g><path d="M12 20.2v-6.4l8-2.2v6.8m-8-2.3 8-2.2"/><ellipse cx="9.8" cy="20.4" rx="2.3" ry="1.65" transform="rotate(-17 9.8 20.4)" fill="currentColor" stroke="none"/><ellipse cx="17.8" cy="18.6" rx="2.3" ry="1.65" transform="rotate(-17 17.8 18.6)" fill="currentColor" stroke="none"/></g>',
  "Arts District": '<path d="m10 12 7-8c2-2 4 0 2 2l-7 8m-2-2c-4 0-3 4-7 7 5 0 9-1 9-5l-2-2z"/>',
  [FARM_CREW]:
    '<path d="M1.8 22.5Q12 13.7 22.2 22.5M8.5 18.6l2-10.8h3l2 10.8m-5.7-3.6h4.3m-2.9 3.1v-1.6h1.6v1.6"/><path d="M10.9 1.2h2.2v5.1h5.1v2.2h-5.1v5.1h-2.2V8.5H5.8V6.3h5.1Z" transform="rotate(26 12 7.4)" fill="currentColor" stroke="none"/>',
};

const MARKS = {
  leaf: '<path d="M19 4c0 9-4 14-10 14a5 5 0 0 1-5-5C4 7 11 5 19 4Z"/><path d="m4 20 8-8"/>',
  crystal: '<path d="m12 3 7 6-3 11H8L5 9l7-6Z"/><path d="m5 9 7 3 7-3m-7 3v8"/>',
  tar: '<path d="M12 3c3 5 7 9 7 13a7 7 0 0 1-14 0c0-4 4-8 7-13Z"/><path d="M8 16a4 4 0 0 0 3 3"/>',
  powder:
    '<path d="M3 18c3-1 3-5 7-5 1-3 4-3 6-1 2 0 3 4 5 6H3z"/><circle cx="8" cy="7" r="1.35" fill="currentColor" stroke="none"/><circle cx="15" cy="5" r="1.35" fill="currentColor" stroke="none"/>',
  speed: '<path d="m13 2-8 12h6l-1 8 9-13h-6l0-7Z"/>',
  chill: '<path d="M20 14a8 8 0 1 1-10-10 7 7 0 0 0 10 10Zm-2-8v4m-2-2h4"/>',
  any: '<path d="M12 2v20M2 12h20M5 5l14 14M19 5 5 19"/>',
  hand: '<rect x="4" y="7" width="12" height="14" rx="2"/><path d="M8 4h10a2 2 0 0 1 2 2v12M10 11l2 3-2 3-2-3 2-3Z"/>',
  cityBlocks: '<path d="M4 4h6v7H4zM14 4h6v4h-6zM14 12h6v8h-6zM4 15h6v5H4z"/>',
  board: '<path d="M3 20h18M5 20V9l7-5 7 5v11M9 20v-5h6v5M9 10h6"/>',
  tools:
    '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="8" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="10" cy="18" r="2"/>',
  dealer: '<path d="m12 3 7 9-7 9-7-9 7-9Z"/>',
  operator:
    '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4"/>',
  income: '<path d="M12 3v12m-4-4 4 4 4-4M5 17v4h14v-4"/>',
  end: '<path d="m4 5 10 7L4 19V5Zm13 0h3v14h-3z"/>',
  dove: '<path d="M22 8l-3.1 1.6c-.8 5.5-4.3 9-9 9H3l3.5-3.4c-2.2-2.2-3.6-5.1-4-9 3.7 1 6.6 2.7 8.7 5.2.6-3 2.6-5.5 5.3-7.4.2 1.5 0 2.6-.3 3.6C17.7 6 19.4 6 20.1 7.5L22 8Z"/><circle cx="18.4" cy="8.3" r=".65" fill="currentColor" stroke="none"/><path d="m20.5 9.2 1.2 4.7m-.6-2.4-2-.4m2.4 2.2 1.7-1.6" stroke-width="1.25"/>',
  zombie:
    '<g stroke-width="1.45"><path d="M4 20v-6a4 4 0 0 1 4-4h.5m-2 6h3m-1.5-1.5v3M2 21l4-1 3 1 3-1.1 3 1.1 3.5-1 3.5 1M12 20l1.3-4-2-2-.4-3.5a1.1 1.1 0 0 1 2.1-.6l1 2.5.4-6.2 2.5-3a1 1 0 0 1 1.7.9l-1.5 3-.2 3.6 2-3.6 2 .3a1 1 0 0 1 0 1.9l-1 .3-1.3 3.4 1.7-1.5 1.1.5a1 1 0 0 1-.7 1.8l-1.9 2.2-2 4.2"/></g>',
  world:
    '<g stroke-width="1.5"><circle cx="12" cy="10" r="6.2"/><path d="M6 10h12m-6-6.2c-3.4 3.4-3.4 9 0 12.4m0-12.4c3.4 3.4 3.4 9 0 12.4M2.3 9.5c-.5 5.8 2.7 9.4 7.8 11.2m11.6-11.2c.5 5.8-2.7 9.4-7.8 11.2M2.5 13l2.5 1.5m-.8 3.1 3 .4m14.3-5-2.5 1.5m.8 3.1-3 .4"/></g>',
  footsteps:
    '<path d="M5.5 12C3.5 11 3.4 8.7 4.1 6.9c.6-1.7 2.5-2.9 4-2.2 1.8.9 1.6 2.9.8 4.4-.8 1.6-1.7 3.7-3.4 2.9Zm-1 2.2c1.3-.3 2.2.6 2 1.9l-.2.9c-.2 1-1.1 1.6-2 1.3-.9-.3-1.2-1.1-1-2l.2-.8c.1-.6.5-1.1 1-1.3Zm11.1 1.2c-1.9.3-2.5-1.8-2.9-3.6-.5-1.7-.2-3.6 1.7-4.2 1.6-.5 3.1 1 3.5 2.7.5 2-.2 4.8-2.3 5.1Zm.3 2.4c.7 0 1.3.4 1.5 1.1l.3.9c.2.9-.3 1.8-1.2 2-.9.2-1.7-.3-2-1.2l-.2-.8c-.3-1 .5-2 1.6-2Z"/>',
  trophy: '<path d="M8 4h8v6a4 4 0 0 1-8 0V4ZM8 6H4v2a4 4 0 0 0 4 4m8-6h4v2a4 4 0 0 1-4 4m-4 2v5m-4 1h8"/>',
  waiting: '<path d="M6 3h12m-12 18h12M7 3c0 5 1 7 5 9-4 2-5 4-5 9m10-18c0 5-1 7-5 9 4 2 5 4 5 9"/>',
  draw: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 8v8m-4-4h8"/>',
  hitman:
    '<path d="M12 3a7 7 0 0 0-4 13v4h8v-4a7 7 0 0 0-4-13Zm-2 14v3m4-3v3"/><circle cx="9" cy="11" r="1.1" fill="currentColor" stroke="none"/><circle cx="15" cy="11" r="1.1" fill="currentColor" stroke="none"/><path d="m11.5 14 .5-1 .5 1"/>',
  bounce:
    '<path d="M5 14V8a2 2 0 0 1 2-2h1V5a1.5 1.5 0 0 1 3 0v1h1V4a1.5 1.5 0 0 1 3 0v2h1V5a1.5 1.5 0 0 1 3 0v8l-2 4v4H8v-4Z"/><path d="M8 8v3m3-4v3m4-3v3m-6 6 1-2h4a1.5 1.5 0 0 0 0-3h-3"/>',
  take: '<path d="M2 6l4 1-2 10-3-1M22 6l-4 1 2 10 3-1M6 8l4-1 2 1m6 0-4-1-5 4 1 1.5 3-1.5 4.7 4.4a1.2 1.2 0 0 1-1.7 1.7l-2.8-2.4m2.8 2.4a1.2 1.2 0 0 1-1.7 1.7l-2.2-1.9m2.2 1.9a1.2 1.2 0 0 1-1.7 1.2l-5-3.6-3-1m13-.3 2-.8"/>',
  swapCards: '<path d="M3 4h5v6H3zm13 10h5v6h-5zM11 7h9m-3-3 3 3-3 3m-4 7H4m3-3-3 3 3 3"/>',
  discard: '<path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/>',
  cash: '<circle cx="12" cy="12" r="8"/><path d="M12 6v12m3-9h-5a1.5 1.5 0 0 0 0 3h4a1.5 1.5 0 0 1 0 3H9"/>',
  activate: '<path d="M12 20V5m-6 6 6-6 6 6"/>',
  target: '<path d="M5 9V5h4m6 0h4v4m0 6v4h-4m-6 0H5v-4"/><circle cx="12" cy="12" r="2"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  expand: '<path d="m5 9 7 7 7-7"/>',
  rival: '<path d="m12 3 9 5v7l-9 6-9-6V8l9-5Z"/><path d="m8 10 4 5 4-5"/>',
  player: '<circle cx="12" cy="8" r="3"/><path d="M5 20v-2a7 7 0 0 1 14 0v2"/>',
  trade: '<path d="M4 8h15m-4-4 4 4-4 4M20 16H5m4 4-4-4 4-4"/>',
} as const;

export type PhoneMark = keyof typeof MARKS;
const markSvg = (shapes: string): string =>
  '<svg class="v-mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  shapes +
  "</svg>";

export const mark = (name: PhoneMark): string => markSvg(MARKS[name]);

export const crewMark = (crew: string): string =>
  Object.hasOwn(CREW_MARKS, crew)
    ? '<span class="v-crew-mark" data-crew-mark="' +
      escapeHTML(crew) +
      '" aria-hidden="true">' +
      markSvg(CREW_MARKS[crew]!) +
      "</span>"
    : "";

const SUIT_MARK: Record<CostColor, PhoneMark> = {
  Green: "leaf",
  Blue: "crystal",
  Black: "tar",
  White: "powder",
  Yellow: "speed",
  Purple: "chill",
  Any: "any",
};

export const suit = (color: CostColor): string =>
  '<span class="v-suit" style="' +
  colorStyle(color) +
  '" role="img" aria-label="' +
  resourceName(color) +
  '" title="' +
  resourceName(color) +
  '">' +
  mark(SUIT_MARK[color]) +
  "</span>";

export const phoneOnly = (content: string): string => '<span class="v-phone-only">' + content + "</span>";

export const phoneLabel = (text: string, icon: PhoneMark, amount?: number | string, short?: string): string =>
  '<span class="v-desktop-word">' +
  (short ? mark(icon) : "") +
  escapeHTML(text) +
  "</span>" +
  phoneOnly(
    mark(icon) +
      (short ? '<span class="v-phone-label">' + escapeHTML(short) + "</span>" : "") +
      (amount === undefined ? "" : '<span class="v-phone-number">' + escapeHTML(amount) + "</span>"),
  );

export const cardKind = (c: Card): string => {
  const label = typeLabel(c) + (c.type === "operator" ? ": " + abilityLabel(c) : "");
  return (
    '<span class="v-card-kind" role="img" aria-label="' +
    escapeHTML(label) +
    '" title="' +
    escapeHTML(label) +
    '">' +
    (c.type === "operator" ? operatorGlyph(c) : mark(c.type === "legit" ? "board" : "dealer")) +
    "</span>"
  );
};

const ESCAPES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
export const escapeHTML = (value: unknown): string =>
  String(value).replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);

export const colorStyle = (color: Swatch): string => "--v-card-color:" + COLOR_VALUES[color];
export const dot = (color: Swatch): string =>
  '<span class="v-dot" style="' + colorStyle(color) + '" aria-hidden="true"></span>';
const tokenContent = (color: CostColor, value?: string): string => {
  const label = value ?? resourceName(color);
  const amount = label.match(/[+−-]?\d+/)?.[0];
  return (
    '<span class="v-token-desktop">' +
    '<span aria-hidden="true">' +
    suit(color) +
    "</span>" +
    escapeHTML(label) +
    "</span>" +
    phoneOnly(suit(color) + (amount ? '<span class="v-phone-number">' + escapeHTML(amount) + "</span>" : ""))
  );
};
export const token = (color: CostColor, value?: string): string =>
  '<span class="v-token">' + tokenContent(color, value) + "</span>";
export const inlineToken = (color: CostColor, value?: string): string =>
  '<span class="v-token v-token-inline">' + tokenContent(color, value) + "</span>";

const COST_ORDER: readonly CostColor[] = [...COLORS, "Any"];
const costParts = (cost: readonly CostColor[]): [CostColor, string][] =>
  COST_ORDER.filter((c) => cost.includes(c)).map((c) => [
    c,
    cost.filter((x) => x === c).length + " " + resourceName(c),
  ]);
export const costText = (cost: readonly CostColor[]): string =>
  costParts(cost)
    .map(([, text]) => text)
    .join(" + ");
export const costTokens = (cost: readonly CostColor[]): string =>
  '<span class="v-tokens">' +
  costParts(cost)
    .map(([c, text]) => token(c, text))
    .join("") +
  "</span>";

export const typeClass = (c: Card): string =>
  c.type === "legit" ? "v-location-card" : c.type === "operator" ? "v-operator-card" : "v-illegal-card";
export const typeLabel = (c: Card): string =>
  c.type === "legit" ? "Legit business" : c.type === "operator" ? c.biz : "Distributor";

const ABILITY_LABELS = {
  kill: "Kill a distributor",
  coerce: "Bounce a crew",
  buy: "Steal a distributor",
} as const;
export const abilityLabel = (op: Card): string => (op.ability ? ABILITY_LABELS[op.ability] : "");

export const OPERATOR_EFFECTS = {
  kill: { icon: "hitman", name: "Hitman", verb: "Kill" },
  coerce: { icon: "bounce", name: "Ruffian", verb: "Bounce" },
  buy: { icon: "take", name: "Fixer", verb: "Steal" },
} as const;

export const operatorIcon = (op: Card): PhoneMark =>
  op.ability ? OPERATOR_EFFECTS[op.ability].icon : "operator";

export const operatorGlyph = (op: Card): string =>
  '<span class="v-operator-glyph" data-operator-effect="' +
  (op.ability ?? "") +
  '" aria-hidden="true">' +
  mark(operatorIcon(op)) +
  "</span>";

export const operatorBadge = (op: Card, long = false): string =>
  '<span class="v-operator-effect" title="' +
  escapeHTML(typeLabel(op) + ": " + abilityLabel(op)) +
  '">' +
  operatorGlyph(op) +
  escapeHTML(long ? abilityLabel(op) : op.ability ? OPERATOR_EFFECTS[op.ability].verb : "") +
  "</span>";

/**
 * A card name outside its art still carries its resource and crew/type symbols.
 * Use this in visible markup only; accessible names and saved logs stay plain text.
 */
export function cardIdentity(c: Card): string {
  return (
    '<span class="v-card-identity" data-card-identity="' +
    c.id +
    '">' +
    '<span class="v-card-identity-marks">' +
    suit(c.color) +
    (c.type === "illegal" ? crewMark(c.crew) : cardKind(c)) +
    "</span>" +
    escapeHTML(c.name) +
    "</span>"
  );
}

const cardsByName = new Map(CARDS.map((c) => [c.name, c]));
const cardNames = new RegExp(
  "\\b(?:" +
    [...cardsByName.keys()].map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") +
    ")\\b",
  "g",
);

/** Shared display order for the board and all distributor choice lists.
 * Group only visible distributors; never reorder the underlying game state.
 */
export function distributorGroups(
  ids: readonly number[],
  itemClass: "v-mini-grid" | "v-targets" | "v-choice-row",
  render: (id: number) => string,
): string {
  const crews = new Map<string, number[]>();
  for (const id of ids) {
    const c = card(id);
    if (c.type !== "illegal") continue;
    const members = crews.get(c.crew) ?? [];
    members.push(id);
    crews.set(c.crew, members);
  }
  return CREW_NAMES.map((crew) => {
    const members = crews.get(crew);
    if (!members) return "";
    const name = escapeHTML(crew);
    return (
      '<div class="v-distributor-group" role="group" data-distributor-crew="' +
      name +
      '" aria-label="' +
      name +
      '">' +
      '<div class="v-distributor-group-title" aria-hidden="true">' +
      crewMark(crew) +
      "<span>" +
      name +
      "</span></div>" +
      '<div class="' +
      itemClass +
      '">' +
      members.map(render).join("") +
      "</div></div>"
    );
  }).join("");
}

/** Enrich plain text at the render boundary; never interpolate saved text as HTML. */
export function textWithCards(text: string): string {
  let html = "";
  let offset = 0;
  for (const match of text.matchAll(cardNames)) {
    html += escapeHTML(text.slice(offset, match.index)) + cardIdentity(cardsByName.get(match[0])!);
    offset = match.index + match[0].length;
  }
  return html + escapeHTML(text.slice(offset));
}

export const blockedAttr = (reason: unknown): string => (reason ? " disabled" : "");

// Portrait atlases: three 1024×1536 sheets of twelve cards (3 columns × 4 rows),
// with slightly uneven gutters. Leonard Huff (34) has his own image.
const ATLAS_X: readonly (readonly number[])[] = [
  [0, 344, 685, 1024],
  [0, 343, 685, 1024],
  [0, 342, 686, 1024],
];
const ATLAS_Y: readonly (readonly number[])[] = [
  [0, 367, 727, 1166, 1536],
  [0, 364, 733, 1102, 1536],
  [0, 376, 754, 1138, 1536],
];

function portraitTile(id: number): { x: number; y: number; w: number; h: number; art: string } {
  const sheet = Math.floor(id / 12);
  const n = id % 12;
  const xs = ATLAS_X[sheet] ?? [];
  const ys = ATLAS_Y[sheet] ?? [];
  const col = n % 3;
  const row = Math.floor(n / 3);
  const x = xs[col] ?? 0;
  const y = ys[row] ?? 0;
  const w = (xs[col + 1] ?? 1024) - x - (col < 2 ? 5 : 0);
  const h = (ys[row + 1] ?? 1536) - y - (row < 3 ? 5 : 0);
  const art = CARD_SHEETS[sheet] ?? CARD_SHEETS[0];
  return { x, y, w, h, art };
}

/** Show the entire native illustration, clipping only the neighboring atlas tiles. */
export function fullCardPortrait(c: Card, zombie = false): string {
  const alternate = zombie ? undeadArt(c.id) : undefined;
  const master = fullArt(c.id);
  if (!alternate && master)
    return (
      '<img class="v-full-card-portrait" src="' +
      escapeHTML(master.url) +
      '" width="' +
      master.width +
      '" height="' +
      master.height +
      '" alt="" draggable="false">'
    );
  if (alternate || c.id === 34)
    return (
      '<img class="v-full-card-portrait" src="' +
      escapeHTML(alternate ?? LEON_ART) +
      '" alt="" draggable="false">'
    );
  const { x, y, w, h, art: atlas } = portraitTile(c.id);
  return (
    '<svg class="v-full-card-portrait" width="' +
    w +
    '" height="' +
    h +
    '" viewBox="0 0 ' +
    w +
    " " +
    h +
    '" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false"><svg width="' +
    w +
    '" height="' +
    h +
    '" viewBox="' +
    [x, y, w, h].join(" ") +
    '" overflow="hidden"><image href="' +
    escapeHTML(atlas) +
    '" width="1024" height="1536"></image></svg></svg>'
  );
}

export function portrait(c: Card, zombie = false): string {
  const alternate = zombie ? undeadArt(c.id) : undefined;
  if (alternate)
    return (
      '<div class="v-portrait v-portrait-zombie" aria-hidden="true"><img class="v-undead-art" src="' +
      escapeHTML(alternate) +
      '" alt="" draggable="false"></div>'
    );
  if (c.id === 34)
    return (
      '<div class="v-portrait" aria-hidden="true"><img class="v-portrait-single" src="' +
      escapeHTML(LEON_ART) +
      '" alt="" draggable="false"></div>'
    );
  const { x, y, w, h, art } = portraitTile(c.id);
  return (
    '<div class="v-portrait v-portrait-atlas" aria-hidden="true"><svg class="v-portrait-art" viewBox="' +
    [x, y, w, h].join(" ") +
    '" preserveAspectRatio="xMidYMin slice" focusable="false"><image href="' +
    escapeHTML(art) +
    '" width="1024" height="1536"></image></svg>' +
    "</div>"
  );
}

/** A button with its "why is this disabled" line underneath. */
export function actionCell(
  action: string,
  id: number,
  label: string,
  reason: string,
  primary = false,
): string {
  const help = "v-help-" + action + "-" + id;
  return (
    '<div class="v-action-cell"><button type="button" class="v-button ' +
    (primary ? "v-card-primary" : "") +
    '" data-action="' +
    action +
    '" data-id="' +
    id +
    '" aria-label="' +
    escapeHTML(
      (
        { activate: "Activate", cash: "Cash", discard: "Discard", operator: "See Targets" } as Record<
          string,
          string
        >
      )[action] ?? label.replace(/<.*$/, ""),
    ) +
    '" aria-describedby="' +
    help +
    '"' +
    blockedAttr(reason) +
    ">" +
    label +
    '</button><span id="' +
    help +
    '" class="v-action-help">' +
    escapeHTML(reason || "") +
    "</span></div>"
  );
}
