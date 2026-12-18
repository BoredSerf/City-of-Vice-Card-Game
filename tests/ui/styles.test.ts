/**
 * Every class and id a style rule needs must be produced somewhere, by the page
 * shell or by the TypeScript that renders the game. A rule that fails this can
 * never apply: it is left over from markup that was removed, and should go too.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
const sourceFiles = (dir: string): string[] =>
  readdirSync(join(process.cwd(), dir), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? sourceFiles(dir + "/" + entry.name)
      : entry.name.endsWith(".ts")
        ? [dir + "/" + entry.name]
        : [],
  );
const produced = [...sourceFiles("src"), "web/index.html"].map(read).join("\n");

// Names assembled at run time, such as "v-fx-" + kind, keep every rule with that prefix.
const assembled = [...produced.matchAll(/((?:v|is|has)-[a-z0-9-]*-)(?=["'`]\s*\+|\$\{)/g)].map(
  (m) => m[1] as string,
);
const exists = (name: string): boolean =>
  new RegExp("(?<![A-Za-z0-9_-])" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![A-Za-z0-9_-])").test(
    produced,
  ) || assembled.some((prefix) => name.startsWith(prefix));

/** Drops what a selector does not require: attribute tests, :not(...), and :is()/:where()/:has() lists. */
function required(selector: string): string[] {
  let plain = "";
  for (let i = 0; i < selector.length; i++) {
    const group = /^:(not|is|where|has)\(/.exec(selector.slice(i));
    if (!group) {
      plain += selector[i];
      continue;
    }
    let depth = 1;
    let end = i + group[0].length;
    for (; depth > 0; end++) depth += selector[end] === "(" ? 1 : selector[end] === ")" ? -1 : 0;
    const inner = selector.slice(i + group[0].length, end - 1);
    plain +=
      group[1] === "not" || inner.includes(",")
        ? " "
        : " " +
          required(inner)
            .map((n) => "." + n)
            .join(" ") +
          " ";
    i = end - 1;
  }
  return [...plain.replace(/\[[^\]]*\]/g, " ").matchAll(/[.#](-?[A-Za-z_][A-Za-z0-9_-]*)/g)].map(
    (m) => m[1] as string,
  );
}

function selectors(css: string): string[] {
  const found: string[] = [];
  const inside: string[] = [];
  for (const part of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{|\}/g)) {
    if (part[0] === "}") {
      inside.pop();
      continue;
    }
    const head = (part[1] as string).trim();
    if (!head.startsWith("@") && !inside.some((outer) => outer.startsWith("@keyframes"))) {
      let depth = 0;
      let one = "";
      for (const ch of head + ",") {
        depth += ch === "(" || ch === "[" ? 1 : ch === ")" || ch === "]" ? -1 : 0;
        if (ch === "," && depth === 0) {
          found.push(one.trim());
          one = "";
        } else one += ch;
      }
    }
    inside.push(head);
  }
  return found;
}

describe("stylesheet", () => {
  it("has no rule for markup that no longer exists", () => {
    const orphans = selectors(read("src/ui/styles.css"))
      .map((selector) => ({ selector, missing: required(selector).filter((name) => !exists(name)) }))
      .filter(({ missing }) => missing.length > 0)
      .map(({ selector, missing }) => `${selector}  (nothing produces ${missing.join(", ")})`);
    expect(orphans, "Delete these rules, or the selectors from their lists; they can never apply.").toEqual(
      [],
    );
  });

  it("would notice one", () => {
    expect(required("#vice-smart .v-main:not(.v-old) > .v-gone:hover")).toEqual([
      "vice-smart",
      "v-main",
      "v-gone",
    ]);
    expect(exists("v-gone-" + "for-good")).toBe(false);
    expect(exists("v-main")).toBe(true);
  });
});
