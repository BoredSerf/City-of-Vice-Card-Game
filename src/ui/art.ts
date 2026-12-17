import sheet0 from "./art/vice-art-0.webp";
import sheet1 from "./art/vice-art-1.webp";
import sheet2 from "./art/vice-art-2.webp";
import leon from "./art/vice-leon.webp";

export const CARD_SHEETS = [sheet0, sheet1, sheet2] as const;
export const LEON_ART = leon;

// Native, uncropped card sources. Hosted builds fetch a master only for inspection;
// the offline build inlines the same artwork.
const FULL_ART = import.meta.glob<string>("./art/full/card-*.webp", {
  eager: true,
  import: "default",
  query: "?url",
});
// Intrinsic sizes reserve the right space before the browser decodes a master.
const FULL_SIZE: readonly (readonly [number, number])[] = [
  [960, 1027],
  [960, 1036],
  [724, 724],
  [960, 1011],
  [960, 1020],
  [722, 724],
  [960, 1228],
  [960, 1239],
  [723, 724],
  [960, 1045],
  [960, 1054],
  [960, 1048],
  [700, 743],
  [697, 743],
  [699, 743],
  [698, 745],
  [693, 745],
  [561, 701],
  [696, 748],
  [561, 701],
  [696, 748],
  [639, 815],
  [636, 815],
  [561, 701],
  [686, 759],
  [690, 759],
  [682, 759],
  [686, 761],
  [687, 761],
  [683, 761],
  [679, 768],
  [681, 768],
  [677, 768],
  [561, 701],
  [850, 1062],
  [663, 782],
];
export const fullArt = (id: number): { url: string; width: number; height: number } | undefined => {
  const url = FULL_ART["./art/full/card-" + id + ".webp"];
  const size = FULL_SIZE[id];
  return url && size ? { url, width: size[0], height: size[1] } : undefined;
};

const UNDEAD_ART = import.meta.glob<string>("./art/undead/card-*.webp", {
  eager: true,
  import: "default",
  query: "?url",
});

/** Isolated from normal portrait preloads; a variant is fetched only when used. */
export const undeadArt = (id: number): string | undefined => UNDEAD_ART["./art/undead/card-" + id + ".webp"];

const warmed = new WeakSet<Document>();

/** Start the shared images downloading before the player opens a card view. */
export function warmCardArt(doc: Document): void {
  if (warmed.has(doc) || !/^https?:/.test(doc.baseURI)) return;
  warmed.add(doc);
  for (const href of [...CARD_SHEETS, LEON_ART]) {
    const link = doc.createElement("link");
    link.rel = "preload";
    link.as = "image";
    link.setAttribute("fetchpriority", "low");
    link.href = href;
    doc.head.append(link);
  }
}
