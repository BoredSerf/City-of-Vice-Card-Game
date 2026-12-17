import sheet0 from "./art/vice-art-0.webp";
import sheet1 from "./art/vice-art-1.webp";
import sheet2 from "./art/vice-art-2.webp";
import leon from "./art/vice-leon.webp";

export const CARD_SHEETS = [sheet0, sheet1, sheet2] as const;
export const LEON_ART = leon;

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
