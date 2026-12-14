import sheet0 from "./art/vice-art-0.webp";
import sheet1 from "./art/vice-art-1.webp";
import sheet2 from "./art/vice-art-2.webp";
import leon from "./art/vice-leon.webp";

const SHEETS = {
  "--vice-art-0": sheet0,
  "--vice-art-1": sheet1,
  "--vice-art-2": sheet2,
  "--vice-leon": leon,
};

/**
 * Portraits pick their sprite sheet through these CSS variables from inline
 * styles. A relative URL declared in the stylesheet would then resolve against
 * the page instead of the stylesheet, so the URLs are set here, page-relative.
 */
export function applyCardArt(root: HTMLElement): void {
  for (const [name, url] of Object.entries(SHEETS)) root.style.setProperty(name, `url("${url}")`);
}
