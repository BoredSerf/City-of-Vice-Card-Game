export const TUTORIAL_COLORS = ["Green", "Blue", "White"] as const;
export const COLORS = ["Green", "Blue", "Black", "White", "Yellow", "Purple"] as const;
export type Color = (typeof COLORS)[number];
export type CostColor = Color | "Any";
export type CardType = "illegal" | "legit" | "operator";
export type Ability = "kill" | "coerce" | "buy";

export interface Card {
  readonly id: number;
  readonly name: string;
  readonly color: Color;
  /** Business name for distributors and legit businesses; role for operators. */
  readonly biz: string;
  readonly type: CardType;
  readonly crew: string;
  readonly cost: readonly CostColor[];
  readonly ability?: Ability;
}

export const RESOURCE_NAMES: Readonly<Record<CostColor, string>> = {
  Green: "Leaf",
  Black: "Tar",
  White: "Powder",
  Blue: "Crystal",
  Yellow: "Speederol",
  Purple: "Chillaxipin",
  Any: "Any",
};
export const resourceName = (color: CostColor): string => RESOURCE_NAMES[color];

export const isColor = (value: unknown): value is Color => (COLORS as readonly unknown[]).includes(value);

const INDEPENDENT = "Independent";
export const RUST_BELT = "The Rust Belt";
export const FARM_CREW = "Countryside";
export const currentCrewText = (text: string): string =>
  text.replace(/\bPipeline\b/g, RUST_BELT).replace(/\b(?:Hill Country|The Boonies)\b/g, FARM_CREW);

const CREW_ROWS: readonly (readonly [
  crew: string,
  members: readonly (readonly [string, Color, string])[],
])[] = [
  [
    "The Docks",
    [
      ["Ishmael Kelp", "Green", "Dockside"],
      ["Slick Panzer", "Black", "Waterfront"],
      ["Ivory Crane", "White", "Shipping Office"],
    ],
  ],
  [
    "Club Circuit",
    [
      ["Fizzy Sparks", "Yellow", "Nightclub Bar"],
      ["Colby Dunn", "Blue", "Club Entrance"],
      ["Bianca Starr", "White", "Dance Floor"],
    ],
  ],
  [
    "Trailer Park",
    [
      ["Velvet Zizek", "Purple", "Trailer Door"],
      ["Skeeter Rash", "Black", "Back Window"],
      ["Clover Gaines", "Green", "Front Porch"],
    ],
  ],
  [
    "The Burbs",
    [
      ["Nero Lombardy", "Black", "Poolside"],
      ["Mavis Marlow", "Purple", "Over the Hedge"],
      ["Whitney Whitlock", "White", "Open House"],
    ],
  ],
  [
    RUST_BELT,
    [
      ["Cinder Briggs", "Black", "Scrapyard"],
      ["Dwight Waters", "Blue", "Car Wash"],
      ["Dizzy Diesel", "Yellow", "Repo & Towing"],
    ],
  ],
  [
    "Night Shift",
    [
      ["Vera Veil", "Purple", "Coat Check"],
      ["Iggy Static", "Blue", "Backstage"],
      ["Gigi Watts", "Yellow", "Drum Kit"],
    ],
  ],
  [
    "Arts District",
    [
      ["Lyla Plum", "Purple", "New Age Store"],
      ["Drew Moss", "Green", "Mural Studio"],
      ["Sterling Starch", "White", "Stage Door"],
    ],
  ],
  [
    FARM_CREW,
    [
      ["Sunny Rattle", "Yellow", "Roadside Stand"],
      ["Flint Wheeler", "Blue", "Trucking Route"],
      ["Bud Bramble", "Green", "Country Acreage"],
    ],
  ],
];

const LEGIT_ROWS: readonly (readonly [string, Color])[] = [
  ["Records & Games", "Green"],
  ["Auto Shop", "Blue"],
  ["Budget Motel", "Black"],
  ["Cocktail Bar", "White"],
  ["Festival Grounds", "Yellow"],
  ["Clinic", "Purple"],
];

const OPERATOR_ROWS: readonly (readonly [string, Color, string, Ability])[] = [
  ["Wade Haskett", "Green", "Hitman", "kill"],
  ["Ellis Voss", "Blue", "Hitman", "kill"],
  ["Eddie Pruitt", "Yellow", "Ruffian", "coerce"],
  ["Dottie Bellini", "Purple", "Ruffian", "coerce"],
  ["Leonard Huff", "Black", "Fixer", "buy"],
  ["Simone Mercer", "White", "Fixer", "buy"],
];

function buildCards(): Card[] {
  const cards: Card[] = [];
  for (const [crew, members] of CREW_ROWS)
    for (const [name, color, biz] of members)
      cards.push({ id: cards.length, name, color, biz, type: "illegal", crew, cost: [color] });
  for (const [name, color] of LEGIT_ROWS)
    cards.push({
      id: cards.length,
      name,
      color,
      biz: name,
      type: "legit",
      crew: INDEPENDENT,
      cost: [color, "Any"],
    });
  for (const [name, color, biz, ability] of OPERATOR_ROWS)
    cards.push({
      id: cards.length,
      name,
      color,
      biz,
      type: "operator",
      crew: INDEPENDENT,
      cost: [color],
      ability,
    });
  return cards;
}

/** All 36 cards. A card's id is its index: 0–23 distributors, 24–29 legit, 30–35 operators. */
export const CARDS: readonly Card[] = buildCards();
export const TUTORIAL_CARDS = CARDS.filter(
  (c) =>
    TUTORIAL_COLORS.some((color) => color === c.color) && (c.type !== "operator" || c.ability === "kill"),
);

export function card(id: number): Card {
  const found = CARDS[id];
  if (!found) throw new RangeError(`Unknown card id: ${id}`);
  return found;
}
export const findCard = (id: unknown): Card | undefined => (typeof id === "number" ? CARDS[id] : undefined);

export const CREW_NAMES: readonly string[] = CREW_ROWS.map(([crew]) => crew);
export const crewMembers = (crew: string): readonly Card[] =>
  CARDS.filter((c) => c.type === "illegal" && c.crew === crew);

export const CREW_BONUSES: Readonly<Record<string, string>> = {
  "The Docks": "Whenever you pay to draw, you may draw 2 cards, then discard 1.",
  "Club Circuit": "Cash an inactive legit business for two resources of your choice.",
  "Trailer Park": "When a distributor would be killed or stolen, it returns to your hand instead.",
  "The Burbs": "Activate operators for free. You still pay to use their abilities.",
  [RUST_BELT]: "Once per turn, swap an active distributor with your rival. Pay both cards’ activation costs.",
  "Night Shift": "Gain 1 extra resource each turn and hold up to 12.",
  "Arts District":
    "Play distributors without legit businesses. You still need 3 active legit businesses to win by expansion.",
  [FARM_CREW]: "Trade 2 resources for 1 instead of 4 for 1.",
};
