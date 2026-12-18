// Compares two captures made by `node tests/e2e/look.mjs --capture <dir>`, for
// example one of the base branch and one of a refactor, on the same machine.
// Reports, per screen, which elements changed style or position, and exits with
// 1 when any did. Two captures of the same code agree exactly on both.
//
// The screenshots are there to look at. They are compared only with
// --screenshots, and a difference there alone is not a failure: the same page
// does not always render to the same bytes.
//
//   node tests/e2e/look-compare.mjs <dirA> <dirB> [--positions-only | --styles-only | --screenshots]
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const [a, b] = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
if (!a || !b) throw new Error("Usage: node tests/e2e/look-compare.mjs <dirA> <dirB>");
const only = process.argv.find((arg) => arg.startsWith("--"));
const DETAIL = 6;

const declarations = (style) => {
  const found = new Map();
  let scope = "";
  for (const part of style.split(/(?<=[;{}])/)) {
    if (part.endsWith("{")) scope = part.slice(0, -1) + " ";
    else if (part === "}") scope = "";
    else if (part.includes(":"))
      found.set(scope + part.slice(0, part.indexOf(":")), part.slice(part.indexOf(":") + 1, -1));
  }
  return found;
};

let different = 0;
let compared = 0;
let pictures = 0;
for (const screen of readdirSync(a, { withFileTypes: true }).filter((entry) => entry.isDirectory())) {
  const dirs = [join(a, screen.name), join(b, screen.name)];
  if (!existsSync(dirs[1])) {
    console.log(`${screen.name}: missing from ${b}`);
    different++;
    continue;
  }
  const styles = dirs.map((dir) => JSON.parse(readFileSync(join(dir, "styles.json"), "utf8")));
  const names = new Set(dirs.flatMap((dir) => readdirSync(dir).filter((file) => file.endsWith(".txt"))));
  for (const name of [...names].sort()) {
    compared++;
    const files = dirs.map((dir) => join(dir, name));
    if (!files.every(existsSync)) {
      console.log(`${screen.name}/${name}: only in one capture`);
      different++;
      continue;
    }
    const [left, right] = files.map((file) => readFileSync(file, "utf8").trimEnd().split("\n"));
    const notes = [];
    if (left.length !== right.length) notes.push(`element count ${left.length} -> ${right.length}`);
    let styled = 0;
    let moved = 0;
    for (let i = 0; i < Math.min(left.length, right.length); i++) {
      if (left[i] === right[i]) continue;
      const [whoA, boxA = ""] = left[i].split(" @");
      const [whoB, boxB = ""] = right[i].split(" @");
      const element = whoA.split(" ").slice(0, -1).join(" ");
      if (whoA !== whoB && only !== "--positions-only") {
        if (styled++ < DETAIL) {
          const before = declarations(styles[0][whoA.split(" ").at(-1)] ?? "");
          const after = declarations(styles[1][whoB.split(" ").at(-1)] ?? "");
          const changes = [...new Set([...before.keys(), ...after.keys()])]
            .filter((property) => before.get(property) !== after.get(property))
            .map(
              (property) =>
                `${property}: ${before.get(property) ?? "(none)"} -> ${after.get(property) ?? "(none)"}`,
            );
          notes.push(
            `style of line ${i + 1} ${element || whoA} -> ${whoB.split(" ").slice(0, -1).join(" ")}: ` +
              (changes.slice(0, 4).join("; ") || "hidden or shown") +
              (changes.length > 4 ? `; and ${changes.length - 4} more` : ""),
          );
        }
      } else if (boxA !== boxB && only !== "--styles-only") {
        if (moved++ < DETAIL) notes.push(`position of line ${i + 1} ${element}: ${boxA} -> ${boxB}`);
      }
    }
    if (styled > DETAIL) notes.push(`… ${styled - DETAIL} more elements changed style`);
    if (moved > DETAIL) notes.push(`… ${moved - DETAIL} more elements moved or resized`);
    const shots = files.map((file) => file.replace(/\.txt$/, ".png"));
    if (
      only === "--screenshots" &&
      shots.every(existsSync) &&
      !readFileSync(shots[0]).equals(readFileSync(shots[1]))
    ) {
      pictures++;
      console.log("screenshot differs: " + shots.join(" vs "));
    }
    if (notes.length) {
      different++;
      console.log(`${screen.name}/${name.replace(/\.txt$/, "")}`);
      for (const note of notes) console.log("  " + note);
    }
  }
}
if (only === "--screenshots") console.log(`${pictures} of ${compared} screenshots are not byte-identical`);
console.log(`${different} of ${compared} screens differ in style or position`);
process.exit(different ? 1 : 0);
