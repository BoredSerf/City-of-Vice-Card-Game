/** Markup primitives shared by every screen. None of them read game state. */
import { COLORS, resourceName } from "../engine/index.ts";
import type { Card, CostColor } from "../engine/index.ts";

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

export const CREW_SYMBOLS: Readonly<Record<string, string>> = {
  "The Docks": "✦",
  "Club Circuit": "♦",
  "Trailer Park": "⚒",
  "The Burbs": "♠",
  Pipeline: "⚙",
  "Night Shift": "☾",
  "Arts District": "♣",
  "Hill Country": "▲",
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
export const token = (color: CostColor, value?: string): string =>
  '<span class="v-token">' +
  dot(color) +
  escapeHTML(value === undefined ? resourceName(color) : value) +
  "</span>";
export const inlineToken = (color: CostColor, value?: string): string =>
  '<span class="v-token v-token-inline">' +
  dot(color) +
  escapeHTML(value === undefined ? resourceName(color) : value) +
  "</span>";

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
  buy: "Take a distributor",
} as const;
export const abilityLabel = (op: Card): string => (op.ability ? ABILITY_LABELS[op.ability] : "");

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

export function portrait(c: Card): string {
  if (c.id === 34)
    return '<div class="v-portrait" aria-hidden="true" style="background-image:var(--vice-leon);background-size:cover;background-position:center"></div>';
  const a = Math.floor(c.id / 12);
  const n = c.id % 12;
  const xs = ATLAS_X[a] ?? [];
  const ys = ATLAS_Y[a] ?? [];
  const col = n % 3;
  const row = Math.floor(n / 3);
  const x = xs[col] ?? 0;
  const y = ys[row] ?? 0;
  const w = (xs[col + 1] ?? 1024) - x - (col < 2 ? 5 : 0);
  const h = (ys[row + 1] ?? 1536) - y - (row < 3 ? 5 : 0);
  return (
    '<div class="v-portrait v-portrait-atlas" aria-hidden="true"><span class="v-portrait-art" style="--v-portrait-ratio:' +
    w / h +
    ";background-image:var(--vice-art-" +
    a +
    ");background-size:" +
    (1024 / w) * 100 +
    "% " +
    (1536 / h) * 100 +
    "%;background-position:" +
    (x / (1024 - w)) * 100 +
    "% " +
    (y / (1536 - h)) * 100 +
    '%"></span></div>'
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
