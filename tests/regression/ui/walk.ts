/**
 * Regression record of the interface as it behaves today.
 *
 * A seeded walk clicks through the real interface: at each step it picks one of
 * the controls on the page, uses it, lets some time pass, and records a digest
 * of the whole page markup and of what is stored in the browser. Any change to
 * what the interface renders, enables, stores or does on a click changes a
 * digest from that step on.
 *
 * This pins markup and behaviour, not appearance; `tests/e2e/look.mjs` pins the
 * look. The walks are split over several test files because the test DOM keeps
 * every replaced node in memory, so one long walk per process is the limit.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRng } from "../../../src/engine/index.ts";
import { mount } from "../../../src/ui/app.ts";
import { HOW_TO_UPDATE, UPDATING, digest, dump, readGolden, writeGolden } from "../golden.ts";

const shell = readFileSync(resolve(process.cwd(), "web/index.html"), "utf8");
const markup = shell.match(/<main id="vice-smart"[\s\S]*<\/main>/)?.[0];
if (!markup) throw new Error("web/index.html has no <main id=vice-smart>");

export interface Walk {
  name: string;
  layout: "mobile" | "desktop" | "auto";
  seed: number;
  steps: number;
  /** Used first, in order, as each appears: gets the walk into the part it is meant to cover. */
  first?: string[];
  /** Runs before the interface is mounted, for example to store a saved game. */
  prepare?: () => void;
  /** Also change the Layout switch during the walk. */
  switchLayout?: boolean;
}

export const START_GAME = ['[data-action="opening"]', '[data-action="choose-opening"]'];
export const START_PRACTICE = ['[data-action="tutorial"]'];
export const RESUME = ['[data-action="resume"]'];

/**
 * How often each kind of control is chosen. A kind is picked first, then one of
 * its controls, so thirty cards in view do not crowd out the one Confirm button.
 * Steps that finish a move are favoured so moves complete; leaving the match is
 * possible but rare, so walks spend their steps inside it.
 */
const FINISHES = /-confirm$|^(operator-ok|warning-ok|tutorial-continue|choose-opening|legit-cash-confirm)$/;
const MOVES = new Set([
  "activate",
  "cash",
  "draw",
  "trade",
  "swap",
  "operator",
  "target",
  "discard",
  "trim",
  "generic-pick",
  "pay-plus",
  "pay-minus",
  "trade-from",
  "trade-to",
  "swap-own",
  "draw-discard",
  "docks-toggle",
  "stockpile-trade",
  "select",
]);
const LEAVES = new Set(["main-menu", "restart", "new", "opening", "tutorial", "resume"]);
const FOLLOW_LESSON = "follow-lesson";
const weightOf = (action: string): number =>
  action === FOLLOW_LESSON
    ? 10
    : FINISHES.test(action)
      ? 6
      : MOVES.has(action)
        ? 3
        : LEAVES.has(action)
          ? 0.05
          : action === "inspect" || action === "end"
            ? 2
            : action === "close"
              ? 0.5
              : 1;

interface Control {
  node: HTMLElement;
  action: string;
  label: string;
}

const usable = (node: HTMLElement): boolean =>
  !(node as HTMLButtonElement).disabled && !node.closest("[hidden]") && !node.closest("dialog:not([open])");

/**
 * Everything a click could reach. Controls hidden only by the stylesheet are
 * included: the test DOM does not lay the page out, and their handlers are
 * behaviour worth pinning too.
 */
function controls(root: HTMLElement, includeLayout: boolean): Control[] {
  const scope = root.querySelector<HTMLElement>("dialog[open]") ?? root;
  const found: Control[] = [];
  for (const node of scope.querySelectorAll<HTMLElement>("button, select, summary")) {
    if (!usable(node) || (node.id === "v-layout" && !includeLayout)) continue;
    const action = node.dataset.action ?? node.tagName.toLowerCase() + (node.id ? "#" + node.id : "");
    const label = action + (node.dataset.id ? ":" + node.dataset.id : "") + "@" + found.length;
    found.push({ node, action, label });
  }
  // The practice match marks the control its lesson wants next; usually do as it says.
  const lesson = found.find((control) => control.node.classList.contains("v-tutorial-focus"));
  if (lesson) found.push({ node: lesson.node, action: FOLLOW_LESSON, label: "lesson>" + lesson.label });
  return found;
}

function use(control: Control, q: () => number): string {
  const { node } = control;
  if (node instanceof HTMLSelectElement) {
    const options = [...node.options].filter((option) => !option.disabled);
    const option = options[Math.floor(q() * options.length)];
    if (!option) return control.label + "=(none)";
    node.value = option.value;
    node.dispatchEvent(new Event("input", { bubbles: true }));
    node.dispatchEvent(new Event("change", { bubbles: true }));
    return control.label + "=" + option.value;
  }
  node.click();
  return control.label;
}

const stored = (): string =>
  Object.keys(localStorage)
    .sort()
    .map((key) => key + "=" + localStorage.getItem(key))
    .join("\n");

/** Asset addresses depend on where the checkout lives; everything else is recorded as is. */
const portable = (page: string): string => page.split(process.cwd()).join("");

function run(walk: Walk): string[] {
  localStorage.clear();
  if (walk.layout !== "auto") localStorage.setItem("city-of-vice-layout", walk.layout);
  walk.prepare?.();
  document.body.innerHTML = markup as string;
  const root = document.getElementById("vice-smart") as HTMLElement;
  const app = mount(root, { storage: localStorage, seed: () => walk.seed });
  const q = createRng(walk.seed * 104729 + 7).next;
  const trail: string[] = [];
  const first = [...(walk.first ?? [])];

  const record = (label: string) => {
    const page = portable(root.outerHTML);
    dump(`ui/${walk.name.replace(/[^a-z0-9]+/gi, "-")}/${String(trail.length).padStart(3, "0")}.html`, page);
    trail.push(digest(page + "\n--\n" + stored()) + " " + label);
  };

  try {
    record("start");
    while (trail.length <= walk.steps) {
      const wanted = first.length ? root.querySelector<HTMLElement>(first[0] as string) : null;
      const available = controls(root, walk.switchLayout === true);
      let label: string;
      if (wanted && usable(wanted)) {
        first.shift();
        const action = wanted.dataset.action ?? wanted.tagName.toLowerCase();
        label = "first:" + use({ node: wanted, action, label: action }, q);
      } else if (!available.length) {
        label = "wait";
      } else {
        // With a decision in front of them, a player usually deals with it before anything else.
        const decision = root.querySelector<HTMLElement>("#v-decision");
        const inFront =
          decision && usable(decision) ? available.filter((c) => decision.contains(c.node)) : [];
        const choices = inFront.length && q() < 0.7 ? inFront : available;
        const kinds = [...new Set(choices.map((control) => control.action))];
        let at = q() * kinds.reduce((sum, kind) => sum + weightOf(kind), 0);
        const kind = kinds.find((k) => (at -= weightOf(k)) < 0) ?? (kinds[0] as string);
        const ofKind = choices.filter((control) => control.action === kind);
        label = use(ofKind[Math.floor(q() * ofKind.length)] as Control, q);
      }
      // Sometimes look again at once, sometimes after animations and the rival have moved on.
      const pause = label === "wait" ? 600 : ([0, 150, 400, 2500][Math.floor(q() * 4)] as number);
      vi.advanceTimersByTime(pause);
      record(label + " +" + pause);
    }
  } finally {
    app.destroy();
  }
  return trail;
}

/**
 * Defines one test per walk, compared with `<file>.golden.json` beside the test,
 * and one that checks the walks used every control named in `mustUse`.
 */
export function recordWalks(testFile: string, walks: Walk[], mustUse: string[]): void {
  const goldenFile = testFile.replace(/\.test\.ts$/, ".golden.json");
  describe("interface regression record", () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    });
    afterEach(() => {
      vi.useRealTimers();
      localStorage.clear();
    });

    const golden = readGolden<Record<string, string[]>>(goldenFile) ?? {};
    const recorded: Record<string, string[]> = {};

    for (const walk of walks)
      it(walk.name, { timeout: 120_000 }, () => {
        const trail = run(walk);
        recorded[walk.name] = trail;
        if (UPDATING) return;
        const expected = golden[walk.name];
        if (!expected) throw new Error(`No record for "${walk.name}". Run \`npm run golden:update\`.`);
        const at = trail.findIndex((line, i) => line !== expected[i]);
        if (at >= 0 || trail.length !== expected.length)
          throw new Error(
            `"${walk.name}" first differs at step ${at}: recorded "${expected[at]}", now "${trail[at]}". ` +
              `The step before was "${trail[at - 1] ?? "the start"}". ${HOW_TO_UPDATE}`,
          );
      });

    it("the walks use the controls they are meant to cover", () => {
      const labels = Object.values(recorded).flat().join("\n");
      for (const action of mustUse)
        expect(labels, "no walk used " + action).toMatch(new RegExp(`[ :]${action}[:@ ]`));
      if (UPDATING) writeGolden(goldenFile, recorded);
    });
  });
}
