// Regression record of the look, taken in a real browser from the hosted build
// in dist/. Run `npm run build` first.
//
// It plays fixed stories (menus, a practice match, saved games at particular
// moments) at several screen sizes. After every step it reads the computed
// style of every element, which is what the stylesheet works out for it once
// all rules, overrides and media queries are applied, and keeps one digest per
// screen. Reordering, merging or deleting CSS rules is safe exactly when those
// digests do not change. Computed styles do not depend on installed fonts, so
// the record is the same on every machine.
//
//   node tests/e2e/look.mjs                  compare with tests/regression/look.golden.json
//   UPDATE_GOLDEN=1 node tests/e2e/look.mjs  record it again after an intended change
//   LOOK_FONT=Verdana node tests/e2e/look.mjs  replay with another typeface standing in for Arial;
//                                            it must still match, or the record depends on fonts
//   node tests/e2e/look.mjs --capture <dir>  also save, per screen, every element's styles and
//                                            position and a screenshot, to compare two versions
//                                            on one machine (see look-compare.mjs)
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { newSession, saveSession } from "../../src/app/storage.ts";
import { MOMENTS, momentState } from "../regression/moments.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const GOLDEN = join(root, "tests/regression/look.golden.json");
const UPDATING = process.env.UPDATE_GOLDEN === "1";
const captureAt = process.argv.indexOf("--capture");
const CAPTURE = captureAt > 0 ? resolve(process.argv[captureAt + 1] ?? "look-capture") : undefined;
const SUBDIRECTORY = "/city-of-vice/";
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".webp": "image/webp",
};

// Sizes on both sides of the stylesheet's breakpoints, plus the Layout switch forced each way.
const SCREENS = [
  { name: "phone 320x568", width: 320, height: 568 },
  { name: "phone 390x844", width: 390, height: 844 },
  { name: "tablet 700x1000", width: 700, height: 1000 },
  { name: "tablet 900x1100", width: 900, height: 1100 },
  { name: "desktop 1280x800", width: 1280, height: 800 },
  { name: "Mobile forced at 1100x800", width: 1100, height: 800, layout: "mobile" },
  { name: "Desktop forced at 390x844", width: 390, height: 844, layout: "desktop" },
];

const press = (...actions) => actions.map((action) => `[data-action="${action}"]`);
const view = (name) => `[data-action="phone-view"][data-view="${name}"]`;
const savedGame = (state) => {
  let text = "";
  saveSession({ setItem: (_key, value) => (text = value) }, newSession(state));
  return text;
};
const moment = (name) => {
  const found = MOMENTS.find((m) => m.name === name);
  if (!found) throw new Error("No moment called " + name);
  return momentState(found);
};

/** Each story starts from a fresh page; every step is one control to use, then one screen recorded. */
const STORIES = [
  {
    name: "menus",
    steps: [
      ...press("show-rules", "main-menu", "show-achievements", "main-menu", "opening"),
      ".v-opening-bonus-tip summary",
      ...press(
        "choose-opening",
        "rules",
        "close",
        "inspect",
        "close",
        "crew",
        "close",
        "draw",
        "close",
        "trade",
      ),
      ...press("close", "new", "close", "end"),
    ],
  },
  { name: "practice match", steps: [...press("tutorial"), ...Array(18).fill(".v-tutorial-focus")] },
  {
    name: "mid-game views",
    save: moment("a full hand"),
    steps: [
      ...press("resume"),
      ...["board", "operators", "tools", "hand"].map(view),
      ...press(
        "mobile-fold",
        "mobile-fold",
        "phone-card",
        "phone-jump",
        "stockpile-trade",
        "stockpile-cancel",
      ),
      "#v-history summary",
      "#v-catalog summary",
      ...press("catalog-page"),
      "#v-symbol-guide summary",
      "#v-rules summary",
    ],
  },
  ...MOMENTS.map((m) => {
    const state = momentState(m);
    return { name: m.name, save: state, steps: [...press("resume"), ...(m.then?.(state) ?? [])] };
  }),
];

function serve(dir) {
  const server = createServer(async (req, res) => {
    const requested = decodeURIComponent(new URL(req.url, "http://x").pathname);
    try {
      if (!requested.startsWith(SUBDIRECTORY)) throw new Error("outside");
      const path = normalize("/" + requested.slice(SUBDIRECTORY.length));
      const file = join(dir, path.endsWith("/") ? path + "index.html" : path);
      if (!file.startsWith(dir)) throw new Error("outside");
      res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
      res.end(await readFile(file));
    } catch {
      res.writeHead(404).end("not found");
    }
  });
  return new Promise((done) => server.listen(0, "127.0.0.1", () => done(server)));
}

/** Runs in the page before the game starts: fixed dice, chosen layout, saved game. */
function prepare({ layout, save, font }) {
  if (font) {
    // Stands in for Arial, to show that the record does not depend on how wide or tall text is.
    const face = new FontFace(
      "Arial",
      font
        .split(",")
        .map((name) => `local("${name.trim()}")`)
        .join(", "),
    );
    document.fonts.add(face);
    face.load().catch(() => {});
  }
  crypto.getRandomValues = (words) => {
    words.fill(20261217);
    return words;
  };
  localStorage.clear();
  if (layout) localStorage.setItem("city-of-vice-layout", layout);
  if (save) localStorage.setItem("city-of-vice-save-v1", save);
}

/** Runs in the page: uses one control the way a click or a choice would. */
function use(selector) {
  const node = document.querySelector(selector);
  if (!node) return "absent";
  if (node.disabled) return "disabled";
  if (node instanceof HTMLSelectElement) {
    node.selectedIndex = (node.selectedIndex + 1) % node.options.length;
    node.dispatchEvent(new Event("change", { bubbles: true }));
  } else node.click();
  return "used";
}

/** Runs in the page: one line per element, with a hash of its computed style. */
function fingerprint(withPositions) {
  const game = document.querySelector("#vice-smart");
  for (const animation of document.getAnimations()) {
    try {
      animation.finish();
    } catch {
      // An endless animation cannot finish; hold it at its first frame instead.
      animation.pause();
      animation.currentTime = 0;
    }
  }
  const state = (window.__look ??= { properties: new Set(), rules: [], applied: new Set(), textSized: [] });
  if (!state.rules.length) {
    const collect = (rules, media) => {
      for (const rule of rules) {
        if (rule instanceof CSSMediaRule) collect(rule.cssRules, [...media, rule.conditionText]);
        else if (rule instanceof CSSStyleRule) {
          for (const property of rule.style) {
            state.properties.add(property);
            // A length in ch or ex is as wide as the font's glyphs, so it differs from machine to machine.
            if (/(^|[^a-z0-9#-])-?[\d.]+(ch|ex|cap|ic|lh|rlh)\b/i.test(rule.style.getPropertyValue(property)))
              state.textSized.push({ selector: rule.selectorText, property });
          }
          state.rules.push({ media, selector: rule.selectorText });
        }
      }
    };
    for (const sheet of document.styleSheets) collect(sheet.cssRules, []);
  }
  // Which rules have had something to apply to, so the unexercised ones can be reported.
  state.rules.forEach((rule, i) => {
    if (state.applied.has(i) || !rule.media.every((condition) => matchMedia(condition).matches)) return;
    const plain = rule.selector.replace(/::?(before|after|placeholder|marker|backdrop|selection)\b/g, "");
    const settled = plain.replace(/:(hover|focus-visible|focus-within|focus|active)\b/g, "");
    try {
      if (game.matches(settled) || game.querySelector(settled)) state.applied.add(i);
    } catch {
      state.applied.add(i);
    }
  });

  const elements = [game, ...game.querySelectorAll("*")];
  for (const element of elements) for (const property of element.style ?? []) state.properties.add(property);
  const properties = [...state.properties].sort();
  // Sizes and offsets of generated content are worked out from fonts, so they stay out of the digest.
  const measured =
    /^(width|height|block-size|inline-size|top|right|bottom|left|inset|margin|padding|transform-origin|perspective-origin|grid-template)/;
  // Different names for one thing: `top` is also `inset-block-start`, `width` is also `inline-size`.
  const families = [
    /^(top|right|bottom|left|inset)/,
    /^(min-|max-)?(width|height|block-size|inline-size)/,
    /^margin/,
    /^padding/,
  ];
  const hash = (text) => {
    let a = 0x811c9dc5;
    let b = 0x1000193;
    for (let i = 0; i < text.length; i++) {
      a = Math.imul(a ^ text.charCodeAt(i), 0x01000193);
      b = Math.imul(b + text.charCodeAt(i), 0x85ebca6b) ^ (b >>> 13);
    }
    return (a >>> 0).toString(36) + (b >>> 0).toString(36);
  };
  const styles = {};
  const lines = [];
  for (const element of elements) {
    let depth = 0;
    for (let up = element; up !== game; up = up.parentElement) depth++;
    let line = depth + " " + element.tagName.toLowerCase();
    if (element.id) line += "#" + element.id;
    if (typeof element.className === "string" && element.className.trim())
      line += "." + element.className.trim().split(/\s+/).join(".");
    // What is not displayed has no look; record only that it is hidden.
    if (!element.checkVisibility()) {
      lines.push(line + " hidden");
      continue;
    }
    const computed = element.computedStyleMap();
    // A position the game works out from the page layout and sets directly is not the stylesheet's,
    // under any of its names; neither is a length measured in glyphs.
    const set = families.filter((family) => [...element.style].some((property) => family.test(property)));
    const placed = new Set(properties.filter((property) => set.some((family) => family.test(property))));
    for (const sized of state.textSized) if (element.matches(sized.selector)) placed.add(sized.property);
    let style = "";
    for (const property of properties) {
      if (placed.has(property)) continue;
      const value = computed.get(property);
      if (value !== null && value !== undefined) style += property + ":" + value + ";";
    }
    for (const pseudo of ["::before", "::after"]) {
      const generated = getComputedStyle(element, pseudo);
      if (generated.content === "none" || generated.content === "normal") continue;
      style += pseudo + "{";
      for (const property of properties)
        if (!measured.test(property)) style += property + ":" + generated.getPropertyValue(property) + ";";
      style += "}";
    }
    const id = hash(style);
    line += " " + id;
    if (withPositions) {
      styles[id] = style;
      const box = element.getBoundingClientRect();
      line += " @" + [box.x, box.y, box.width, box.height].map((n) => Math.round(n * 100) / 100).join(",");
    }
    lines.push(line);
  }
  return {
    lines,
    styles,
    unapplied: state.rules
      .filter((_rule, i) => !state.applied.has(i))
      .map((r) => [...r.media, r.selector].join(" { ")),
    rules: state.rules.length,
  };
}

/**
 * Image decoding and scrolling happen in real time, outside the page's stopped
 * clock. Wait until pictures are in and nothing is still moving, giving the
 * game's own timers the same total time on every run.
 */
async function settle(page) {
  const ROUNDS = 30;
  let last = "";
  let round = 0;
  for (; round < ROUNDS; round++) {
    await page.clock.runFor(100);
    const now = await page.evaluate(() => {
      const game = document.querySelector("#vice-smart");
      let moving =
        [...document.images].filter((image) => !image.complete).length + "/" + scrollX + "," + scrollY;
      for (const element of game.querySelectorAll("*"))
        if (element.scrollLeft || element.scrollTop)
          moving += "|" + element.scrollLeft + "," + element.scrollTop;
      return moving + "/" + game.innerHTML.length;
    });
    if (now === last && now.startsWith("0/")) break;
    last = now;
    await new Promise((done) => setTimeout(done, 40));
  }
  await page.clock.runFor((ROUNDS - round) * 100);
}

const slug = (text) => text.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "");

async function record(browser, base, screen) {
  const screens = {};
  let unapplied = [];
  let rules = 0;
  const styles = {};
  for (const story of STORIES) {
    const context = await browser.newContext({ viewport: { width: screen.width, height: screen.height } });
    const page = await context.newPage();
    await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
    await page.addInitScript(prepare, {
      layout: screen.layout,
      save: story.save ? savedGame(story.save) : "",
      font: process.env.LOOK_FONT ?? "",
    });
    await page.goto(base);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForSelector("#v-lobby:not([hidden])");
    const steps = [null, ...story.steps];
    for (let i = 0; i < steps.length; i++) {
      let outcome = "start";
      if (steps[i] !== null) {
        // A result or warning left on screen was recorded by the step before; acknowledge it now.
        for (const ok of press("operator-ok", "warning-ok", "tutorial-continue"))
          if ((await page.evaluate(use, ok + ":not([hidden] *)")) === "used") await page.clock.runFor(3000);
        outcome = await page.evaluate(use, steps[i]);
        await page.clock.runFor(6000);
      }
      const name = `${story.name} / ${String(i).padStart(2, "0")} ${steps[i] ?? "start"} (${outcome})`;
      if (outcome === "absent" || outcome === "disabled") {
        // Nothing was used, so the screen is the one already recorded.
        screens[name] = "unchanged";
        continue;
      }
      if (CAPTURE) await page.waitForLoadState("networkidle");
      await settle(page);
      const print = await page.evaluate(fingerprint, Boolean(CAPTURE));
      screens[name] =
        createHash("sha256")
          .update(print.lines.map((line) => line.split(" @")[0]).join("\n"))
          .digest("hex")
          .slice(0, 12) +
        " " +
        print.lines.length;
      unapplied = print.unapplied;
      rules = print.rules;
      if (CAPTURE) {
        const dir = join(CAPTURE, slug(screen.name));
        mkdirSync(dir, { recursive: true });
        Object.assign(styles, print.styles);
        writeFileSync(join(dir, slug(name) + ".txt"), print.lines.join("\n") + "\n");
        // The visible part only: a full-page picture resizes the window, and the game reacts to that.
        await page.screenshot({ path: join(dir, slug(name) + ".png"), animations: "disabled" });
      }
    }
    // The unexercised-rule tally lives in the page, so carry it from story to story.
    await context.close();
    record.unapplied.set(screen.name, [...(record.unapplied.get(screen.name) ?? []), unapplied]);
  }
  if (CAPTURE)
    writeFileSync(join(CAPTURE, slug(screen.name), "styles.json"), JSON.stringify(styles, null, 1));
  return { screens, rules };
}
record.unapplied = new Map();

const dist = join(root, "dist");
if (!existsSync(join(dist, "index.html"))) throw new Error("dist/ is missing. Run `npm run build` first.");
const server = await serve(dist);
const base = `http://127.0.0.1:${server.address().port}${SUBDIRECTORY}`;
const browser = await chromium.launch();
const started = Date.now();
let recorded;
let ruleCount = 0;
try {
  const results = await Promise.all(SCREENS.map((screen) => record(browser, base, screen)));
  recorded = Object.fromEntries(SCREENS.map((screen, i) => [screen.name, results[i].screens]));
  ruleCount = results[0].rules;
} finally {
  await browser.close();
  server.close();
}

// A rule counts as exercised if, at any screen size, some story gave it an element to style.
const perScreen = [...record.unapplied.values()].map((stories) =>
  stories.reduce((never, story) => never.filter((rule) => story.includes(rule))),
);
const never = perScreen.reduce((all, screen) => all.filter((rule) => screen.includes(rule)));
const count = Object.values(recorded).reduce((n, screens) => n + Object.keys(screens).length, 0);
console.log(`look: ${count} screens recorded in ${Math.round((Date.now() - started) / 1000)}s`);
console.log(
  `look: ${never.length} of ${ruleCount} style rules never had an element to apply to in these stories`,
);
if (CAPTURE) {
  writeFileSync(join(CAPTURE, "unexercised-rules.txt"), never.join("\n") + "\n");
  console.log("look: captured to " + CAPTURE);
}

if (UPDATING) {
  writeFileSync(GOLDEN, JSON.stringify(recorded, null, 1) + "\n");
  console.log("look: record written to tests/regression/look.golden.json");
} else {
  if (!existsSync(GOLDEN))
    throw new Error("tests/regression/look.golden.json is missing. Run `npm run golden:update`.");
  const golden = JSON.parse(readFileSync(GOLDEN, "utf8"));
  const changed = [];
  for (const screen of SCREENS)
    for (const name of new Set([
      ...Object.keys(golden[screen.name] ?? {}),
      ...Object.keys(recorded[screen.name]),
    ]))
      if (golden[screen.name]?.[name] !== recorded[screen.name][name])
        changed.push(`${screen.name}: ${name}`);
  if (changed.length) {
    console.error(`look: ${changed.length} of ${count} screens no longer look as recorded:`);
    for (const line of changed.slice(0, 40)) console.error("  " + line);
    if (changed.length > 40) console.error(`  … and ${changed.length - 40} more`);
    console.error(
      "If the change in look is intended, run `npm run golden:update` and commit the result. To see what changed, " +
        "run `node tests/e2e/look.mjs --capture <dir>` on both versions and `node tests/e2e/look-compare.mjs <dirA> <dirB>`.",
    );
    process.exit(1);
  }
  console.log("look: every screen matches the record");
}
