// Real-browser smoke test of both builds: the hosted site in dist/ and the
// single file in dist-standalone/. Run `npm run build` first.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium, errors } from "playwright";

const root = fileURLToPath(new URL("../../", import.meta.url));
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".webp": "image/webp",
};

// GitHub Pages serves a project site from a subdirectory, so the test does too.
const SUBDIRECTORY = "/city-of-vice/";

function serve(dir) {
  const server = createServer(async (req, res) => {
    const requested = decodeURIComponent(new URL(req.url, "http://x").pathname);
    try {
      if (!requested.startsWith(SUBDIRECTORY)) throw new Error("outside");
      const path = normalize("/" + requested.slice(SUBDIRECTORY.length));
      const file = join(dir, path.endsWith("/") ? path + "index.html" : path);
      if (!file.startsWith(dir)) throw new Error("outside");
      const body = await readFile(file);
      res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
      res.end(body);
    } catch {
      res.writeHead(404).end("not found");
    }
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

const endButton = "#v-end";
const text = (page, selector) => page.locator(selector).innerText();

/** Check the native portrait viewports and decode their shared source once. */
async function checkPortraits(tiles) {
  const frames = await tiles.evaluateAll((nodes) =>
    nodes
      .filter((node) => node.getClientRects().length > 0)
      .map((node) => {
        const frame = node.parentElement.getBoundingClientRect();
        const art = node.getBoundingClientRect();
        return {
          image: node.querySelector("image")?.getAttribute("href"),
          covers: Math.abs(frame.width - art.width) < 1 && Math.abs(frame.height - art.height) < 1,
          aspect: node.getAttribute("preserveAspectRatio"),
          region: node.getAttribute("viewBox")?.split(" ").map(Number),
        };
      }),
  );
  assert.ok(frames.length > 0, "portraits are visible");
  assert.ok(
    frames.every(
      ({ image, covers, aspect, region }) =>
        image &&
        covers &&
        aspect === "xMidYMin slice" &&
        region?.length === 4 &&
        region[2] > 0 &&
        region[3] > 0,
    ),
    "portrait art fills its tile without stretching",
  );
  const decoded = await tiles.first().evaluate(
    async (_node, urls) =>
      Promise.all(
        urls.map(async (url) => {
          const image = new Image();
          image.src = url;
          await image.decode();
          return image.naturalWidth > 0;
        }),
      ),
    [...new Set(frames.map((frame) => frame.image))],
  );
  assert.ok(decoded.every(Boolean), "the native portraits' image sources decode");
}

async function checkLandscape(locator, label) {
  const sizes = await locator.evaluateAll((nodes) =>
    nodes
      .map((el) => {
        const { width, height } = el.getBoundingClientRect();
        return [width, height];
      })
      .filter(([w, h]) => w > 0 && h > 0),
  );
  assert.ok(sizes.length > 0 && sizes.every(([w, h]) => w >= h * 1.3), label + " stays landscape");
}

/** Dismisses any result or warning dialog until it is the player's move again. */
async function waitForPlayerTurn(page) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (await page.locator("#v-lobby").isVisible()) return "over";
    let waitingForOverlay = false;
    for (const action of ["operator-ok", "warning-ok"]) {
      const ok = page.locator(`[data-action="${action}"]`);
      if (!(await ok.isVisible())) continue;
      waitingForOverlay = true;
      if (!(await ok.isEnabled())) continue;
      try {
        await ok.click({ timeout: 500 });
      } catch (error) {
        // The outcome can replace the overlay while its animation is running.
        // Re-evaluate the lobby and the current overlay rather than clicking a stale button.
        if (!(error instanceof errors.TimeoutError)) throw error;
      }
    }
    if (!waitingForOverlay) {
      const label = await page.locator(endButton).getAttribute("aria-label");
      if (/^End turn$|^Keep \d+ resources$/.test(label ?? "")) return "play";
    }
    await page.waitForTimeout(60);
  }
  throw new Error("The rival's turn did not finish");
}

/** Follow all highlighted actions after collecting the opening income. */
async function finishTutorialHints(page) {
  await page.locator('#v-hand [data-action="activate"].v-tutorial-focus').click();
  assert.equal(
    (await text(page, '[role="progressbar"][aria-label="You: distributors"] strong')).trim(),
    "2/6",
  );
  assert.equal(await page.locator(endButton + ".v-tutorial-focus").count(), 1);
  await page.locator(endButton).click();
  assert.equal(await waitForPlayerTurn(page), "play");
  await page.locator("#v-draw.v-tutorial-focus").click();
  await page.locator('[data-action="draw-confirm"].v-tutorial-focus').click();
  assert.match(await text(page, "#v-tutorial-tip-title"), /cash a distributor/i);
  assert.equal(await page.locator("#v-tutorial-done[open]").count(), 0);
  await page.locator('#v-hand [data-action="cash"].v-tutorial-focus').click();
  await page.locator('[data-action="cash-confirm"].v-tutorial-focus').click();
  assert.match(await text(page, "#v-tutorial-tip-title"), /third business/i);
  await page.locator('#v-hand [data-action="activate"].v-tutorial-focus').click();
  assert.equal(await page.locator("#v-tutorial-done[open]").count(), 0);
  await page.locator(endButton + ".v-tutorial-focus").click();
  assert.equal(await waitForPlayerTurn(page), "play");
  assert.match(await text(page, "#v-tutorial-tip-title"), /activate an operator/i);
  await page.locator('#v-hand [data-action="activate"].v-tutorial-focus').click();
  await page.locator('#v-operators [data-action="operator"].v-tutorial-focus').click();
  await page.locator('[data-action="target"].v-tutorial-focus').click();
  await page.locator('[data-action="operator-confirm"].v-tutorial-focus').click();
  const hitmanOK = page.locator('[data-action="operator-ok"].v-tutorial-focus:enabled');
  await hitmanOK.waitFor();
  assert.match(await hitmanOK.evaluate((button) => getComputedStyle(button).backgroundImage), /gradient/);
  await hitmanOK.click();
  assert.match(await text(page, "#v-tutorial-tip-title"), /buy a legit business/i);
  await page.locator('#v-hand [data-action="activate"].v-tutorial-focus').click();
  await page.locator('[data-action="generic-pick"].v-tutorial-focus').click();
  await page.locator('[data-action="generic-confirm"].v-tutorial-focus').click();
  await page.locator("#v-tutorial-done[open]").waitFor();
  assert.equal(
    (await text(page, '[role="progressbar"][aria-label="You: distributors"] strong')).trim(),
    "3/6",
  );
  await page.getByRole("button", { name: "Keep playing" }).click();
  assert.equal(await page.locator(".v-tutorial-focus").count(), 0);
}

async function playThrough(browser, url, { offline }) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const problems = [];
  const requests = [];
  page.on("pageerror", (error) => problems.push("page error: " + error.message));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push("console error: " + message.text());
  });
  page.on("requestfailed", (request) => problems.push("failed request: " + request.url()));
  page.on("request", (request) => requests.push(request.url()));
  page.on("response", (response) => {
    if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`);
  });

  await page.goto(url);
  const newGame = page.locator('[data-action="opening"]');
  await newGame.waitFor();
  assert.equal((await newGame.innerText()).trim(), "New game");
  const layout = page.locator("#v-layout");
  await layout.selectOption("mobile");
  assert.equal(await page.locator("#vice-smart").getAttribute("data-layout"), "mobile");
  await page.reload();
  assert.equal(await layout.inputValue(), "mobile", "layout choice survives a reload");
  await layout.selectOption("auto");
  assert.equal(await page.locator('[data-action="resume"]').count(), 0, "no saved game on first visit");
  assert.ok(
    await page.locator(".v-lobby-art").evaluate((img) => img.complete && img.naturalWidth > 0),
    "menu artwork loads",
  );

  // Rules and achievements open from the menu and come back.
  await page.locator('[data-action="show-rules"]').click();
  assert.match(await text(page, "#v-lobby h1"), /Rules/);
  await page.locator('#v-lobby [data-action="main-menu"]').click();
  await page.locator('[data-action="show-achievements"]').click();
  assert.match(await text(page, ".v-achievements-intro"), /0 of 20 earned/);
  await page.locator('#v-lobby [data-action="main-menu"]').click();

  await page.locator('[data-action="tutorial"]').click();
  assert.match(await text(page, "#v-game-mode"), /Tutorial/i);
  assert.equal(await page.locator("#v-resources .v-resource").count(), 3);
  await page.locator(endButton).click();
  assert.equal(await page.locator("#v-draw").isDisabled(), true);
  assert.equal(await page.locator(endButton).isDisabled(), true);
  await finishTutorialHints(page);
  await page.locator('#v-game-board [data-action="main-menu"]').click();
  assert.equal(await page.locator('[data-action="resume"]').count(), 0, "tutorial is not a saved game");

  await newGame.click();
  assert.equal(await page.locator('[data-action="choose-opening"]').count(), 24);
  assert.equal(await page.locator('#v-lobby [data-action="main-menu"]').count(), 0);
  await checkPortraits(page.locator(".v-opening-choice .v-portrait-art"));
  await page.locator('[data-action="choose-opening"][data-id="0"]').click();
  await page.locator("#v-game-board").waitFor();
  await checkPortraits(page.locator("#v-empire .v-portrait-art"));
  const expansion = page.getByRole("region", { name: "Expansion progress", exact: true });
  assert.equal(await expansion.isVisible(), true, "desktop shows the shared expansion gauges");
  assert.equal(await expansion.getByRole("progressbar", { name: "You: distributors" }).innerText(), "1/9");
  assert.equal(
    await expansion.getByRole("progressbar", { name: "You: legit businesses" }).innerText(),
    "0/3",
  );
  const leaf = page.locator("#v-resources .v-token-desktop").filter({ hasText: "Leaf" });
  assert.equal(
    await leaf.locator(".v-suit .v-mark").isVisible(),
    true,
    "desktop pairs suit symbols and names",
  );
  if (!offline && process.env.DESKTOP_GAUGE_SCREENSHOT) {
    await page.screenshot({ path: process.env.DESKTOP_GAUGE_SCREENSHOT, animations: "disabled" });
  }

  assert.match(await text(page, endButton), /Collect income/);
  await page.locator(endButton).click();
  assert.equal((await text(page, endButton)).trim(), "End turn");
  assert.equal((await page.locator("#v-hand [data-id]").count()) > 0, true, "the hand is shown");

  // Play a few turns: pass, let the rival act, keep under the resource limit.
  for (let turn = 0; turn < 4; turn++) {
    await page.locator(endButton).click();
    if ((await waitForPlayerTurn(page)) === "over") break;
    while (/^Keep/.test((await text(page, endButton)).trim())) {
      await page.locator('[data-action="trim"]:not([disabled])').first().click();
    }
  }

  // An unfinished game survives a reload and resumes where it stopped.
  if (await page.locator("#v-game-board").isVisible()) {
    const before = {
      hand: await page.locator("#v-hand").innerHTML(),
      empire: await page.locator("#v-empire").innerHTML(),
      rival: await text(page, "#v-rival-count").catch(() => ""),
    };
    await page.reload();
    const resume = page.locator('[data-action="resume"]');
    await resume.waitFor();
    await resume.click();
    await page.locator("#v-game-board").waitFor();
    assert.equal(await page.locator("#v-hand").innerHTML(), before.hand, "hand restored");
    assert.equal(await page.locator("#v-empire").innerHTML(), before.empire, "businesses restored");
    assert.equal((await text(page, endButton)).trim(), "End turn");
  }

  if (offline) {
    const external = requests.filter((u) => !u.startsWith("data:") && u !== url);
    assert.deepEqual(external, [], "the standalone file loads nothing else");
  }
  assert.deepEqual(problems, []);
  await context.close();
}

async function checkPhone(browser, url) {
  for (const width of [320, 390, 430]) {
    const context = await browser.newContext({
      viewport: { width, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    await page.goto(url);
    await page.locator('[data-action="tutorial"]').click();
    await page.locator("#v-game-board").waitFor();
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
      "no sideways page scrolling at " + width,
    );
    const tutorialGauge = page.getByRole("progressbar", { name: "You: distributors", exact: true });
    assert.equal(await tutorialGauge.getAttribute("aria-valuemax"), "6");
    assert.equal(await tutorialGauge.getAttribute("aria-valuenow"), "1");
    assert.equal(
      await page.getByRole("progressbar", { name: /legit businesses/ }).count(),
      0,
      "tutorial has no legit requirement",
    );
    assert.ok(await page.getByRole("heading", { name: /^Your hand/ }).isVisible());
    const hand = page.locator("#v-hand");
    assert.ok(await hand.evaluate((el) => el.scrollWidth > el.clientWidth), "hand scrolls at phone width");
    const position = page.locator("#v-phone-card-position");
    assert.match(await position.innerText(), /^1\//);
    const railWidth = await hand.evaluate((el) => el.clientWidth);
    const firstCard = await hand.locator(".v-character").first().boundingBox();
    assert.ok(firstCard && firstCard.width >= railWidth - 1, "one full-width card fills the phone hand");
    await page.getByRole("button", { name: "Next card", exact: true }).click();
    await page.waitForFunction(() =>
      document.querySelector("#v-phone-card-position")?.textContent?.startsWith("2/"),
    );
    await page.getByRole("button", { name: "Previous card", exact: true }).click();
    await page.waitForFunction(() =>
      document.querySelector("#v-phone-card-position")?.textContent?.startsWith("1/"),
    );
    const suits = page.locator("#v-phone-jump button");
    assert.ok((await suits.count()) > 1);
    await suits.nth(1).click();
    await page.waitForFunction(() =>
      document.querySelector("#v-phone-card-position")?.textContent?.startsWith("2/"),
    );
    assert.equal(await suits.nth(1).getAttribute("aria-pressed"), "true");
    assert.equal(
      await suits.nth(1).evaluate((button) => getComputedStyle(button).backgroundColor),
      "rgb(191, 219, 190)",
      "only the selected shortcut uses pale green",
    );
    assert.equal(await suits.first().getAttribute("aria-pressed"), "false");
    const selectedCard = hand.locator(
      '.v-character[data-card-id="' + (await suits.nth(1).getAttribute("data-id")) + '"]',
    );
    assert.equal(await selectedCard.evaluate((card) => getComputedStyle(card).outlineStyle), "none");
    await suits.first().click();
    await page.waitForFunction(() =>
      document.querySelector("#v-phone-card-position")?.textContent?.startsWith("1/"),
    );
    const bottom = page.locator(".v-turn-actions");
    await checkPortraits(hand.locator(".v-portrait-art"));
    assert.equal(await bottom.evaluate((el) => getComputedStyle(el).position), "fixed");
    const tabs = page.locator(".v-phone-nav [data-view]");
    assert.deepEqual(await tabs.evaluateAll((els) => els.map((el) => el.dataset.view)), [
      "hand",
      "operators",
      "board",
      "tools",
    ]);
    await page.getByRole("button", { name: "Tools", exact: true }).click();
    assert.ok(await page.locator("#v-symbol-guide").isVisible());
    for (const id of ["v-board-menu", "v-new-game", "v-layout", "v-trade", "v-swap"])
      assert.equal(await page.locator("#" + id).isVisible(), false, id + " is not shown in Tools");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.locator('[data-action="phone-view"][data-view="hand"]').click();
    assert.ok(await page.locator(".v-header #v-board-menu").isVisible(), "main menu is reachable from Hand");
    const buttons = await bottom.locator("button").evaluateAll((els) =>
      els.map((el) => ({
        bottom: el.getBoundingClientRect().bottom,
        height: el.getBoundingClientRect().height,
      })),
    );
    assert.ok(
      buttons.every((b) => b.bottom <= 844 && b.height >= 44),
      "turn controls are reachable",
    );
    const phoneTab = (view) => page.locator(`[data-action="phone-view"][data-view="${view}"]`);
    assert.equal(
      await phoneTab("tools")
        .locator(".v-phone-label")
        .evaluate((node) => getComputedStyle(node).color),
      "rgb(245, 237, 217)",
      "inactive navigation labels remain light",
    );
    assert.equal(
      await phoneTab("hand")
        .locator(".v-phone-label")
        .evaluate((node) => getComputedStyle(node).color),
      "rgb(46, 38, 20)",
      "selected navigation label switches to dark ink",
    );
    const startTurn = await text(page, "#v-turn");
    await phoneTab("board").click();
    assert.equal(await hand.isVisible(), false, "board view does not stack the hand below it");
    for (const id of ["v-empire-details", "v-rival-details"]) {
      const toggle = page.locator(`[aria-controls="${id}"]`);
      assert.equal(await page.locator("#" + id + " > .v-mini-grid").isVisible(), false);
      await toggle.click();
      assert.equal(await toggle.getAttribute("aria-expanded"), "true");
      assert.equal(await page.locator("#" + id + " > .v-mini-grid").isVisible(), true);
      await toggle.click();
      assert.equal(await page.locator("#" + id + " > .v-mini-grid").isVisible(), false);
    }
    await phoneTab("tools").click();
    assert.equal(await page.locator("#v-phone-tools").isVisible(), false);
    assert.equal(await page.locator("#v-rules").isVisible(), true);
    const legend = page.locator("#v-symbol-guide");
    assert.equal(await page.locator('[data-view="map"], [data-action="map-toggle"]').count(), 0);
    assert.equal(await legend.locator("summary").textContent(), "Symbols");
    await legend.locator("summary").click();
    assert.deepEqual(
      await legend
        .locator("#v-symbol-legend .v-suit")
        .evaluateAll((icons) => icons.map((icon) => icon.getAttribute("aria-label"))),
      ["Leaf", "Crystal", "Powder"],
    );
    assert.ok(await legend.getByText("Discard", { exact: true }).isVisible());
    assert.ok(await legend.getByText("Hitman", { exact: true }).isVisible());
    assert.equal(await legend.getByText("Ruffian", { exact: true }).count(), 0);
    assert.equal(await legend.getByText("Fixer", { exact: true }).count(), 0);
    assert.equal(await legend.getByText("Zombie", { exact: true }).count(), 0, "no Easter egg spoiler");
    const catalog = page.locator("#v-catalog");
    await catalog.locator("summary").click();
    const galleryCards = await catalog
      .locator(".v-catalog-card .v-portrait")
      .evaluateAll((cards) =>
        cards.map((c) => c.getBoundingClientRect().width > c.getBoundingClientRect().height),
      );
    assert.ok(galleryCards.length > 0 && galleryCards.every(Boolean), "gallery portraits stay landscape");
    await catalog.locator("summary").click();
    await legend.locator("summary").click();
    await phoneTab("hand").click();
    assert.equal(await phoneTab("hand").getAttribute("aria-pressed"), "true");
    assert.equal(await hand.isVisible(), true);
    assert.equal(await text(page, "#v-turn"), startTurn, "tabs stay in the same match and turn");
    assert.equal(await page.locator("#v-resources").isVisible(), true);
    const incomeButton = page.getByRole("button", { name: /Collect income/ });
    assert.equal(await incomeButton.locator(".v-phone-only .v-mark").isVisible(), true);
    assert.equal(await incomeButton.locator(".v-desktop-word").isVisible(), false);
    assert.equal(await incomeButton.locator(".v-phone-label").innerText(), "Collect");
    await incomeButton.click();
    const activate = page.locator('#v-hand [data-action="activate"].v-tutorial-focus');
    await activate.waitFor();
    const activateBox = await activate.boundingBox();
    const resources = await page.locator("#v-resources").boundingBox();
    assert.ok(
      activateBox && resources && activateBox.y + activateBox.height <= resources.y,
      "the focused card action is above the resources dock",
    );
    const snapshot = process.env.PHONE_SCREENSHOT;
    if (width === 390 && snapshot) {
      await hand.scrollIntoViewIfNeeded();
      await page.screenshot({ path: snapshot, animations: "disabled" });
    }
    if (width === 390) await finishTutorialHints(page);
    await context.close();
  }
}
async function checkSharpPhonePortraits(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1100, height: 844 }, isMobile: true });
  try {
    const page = await context.newPage();
    await page.goto(url);
    await page.locator("#v-layout").selectOption("desktop");
    await page.locator('[data-action="opening"]').click();
    await page.locator('[data-action="choose-opening"][data-id="0"]').click();
    await page.locator("#v-game-board").waitFor();
    await page.evaluate(() => {
      const key = "city-of-vice-save-v1";
      const saved = JSON.parse(localStorage.getItem(key));
      const game = saved.game;
      game.phase = "play";
      game.players[0].active = [0];
      game.players[0].hand = [8, 5, 3];
      game.players[1].active = [22];
      game.players[1].hand = [];
      game.deck = Array.from({ length: 36 }, (_, id) => id).filter((id) => ![0, 3, 5, 8, 22].includes(id));
      game.discard = [];
      localStorage.setItem(key, JSON.stringify(saved));
    });
    await page.reload();
    await page.locator('[data-action="resume"]').click();
    const portraits = page.locator("#v-hand .v-portrait");
    const backgrounds = () =>
      portraits.evaluateAll((arts) =>
        arts.map((art) => art.querySelector(".v-phone-portrait-image")?.src ?? "none"),
      );
    assert.deepEqual(await backgrounds(), ["none", "none", "none"], "desktop keeps the atlas");
    const sharpRequests = [];
    page.on("request", (request) => {
      if (/phone-art\/card-/.test(request.url())) sharpRequests.push(request.url());
    });
    let releaseNeighbor;
    const delay = new Promise((resolve) => {
      releaseNeighbor = resolve;
    });
    await page.route("**/phone-art/card-5.webp", async (route) => {
      await Promise.race([delay, new Promise((resolve) => setTimeout(resolve, 5000))]);
      await route.continue();
    });
    await page.locator("#v-layout").selectOption("mobile");
    await page.setViewportSize({ width: 390, height: 844 });
    const [clover, bianca, fizzy] = await backgrounds();
    assert.match(clover, /phone-art\/card-8.webp/);
    assert.match(bianca, /phone-art\/card-5.webp/, "the neighbor starts loading before the swipe");
    assert.equal(fizzy, "none", "more distant cards do not request HD yet");
    const cardFrame = (id) => page.locator('#v-hand [data-card-id="' + id + '"] .v-portrait');
    await cardFrame(8).locator(".v-phone-portrait-image.is-ready").waitFor();
    const next = page.getByRole("button", { name: "Next card", exact: true });
    await next.click();
    await page.waitForFunction(() =>
      document.querySelector("#v-phone-card-position")?.textContent?.startsWith("2/"),
    );
    const preview = cardFrame(5).locator(".v-phone-portrait-preview");
    const sharp = cardFrame(5).locator(".v-phone-portrait-image");
    assert.equal(await sharp.evaluate((img) => getComputedStyle(img).opacity), "0");
    assert.ok(
      await preview.evaluate(async (img) => {
        await img.decode();
        return img.naturalWidth === 128 && img.naturalHeight === 72;
      }),
    );
    const before = await preview.boundingBox();
    releaseNeighbor();
    await cardFrame(5).locator(".v-phone-portrait-image.is-ready").waitFor();
    const after = await sharp.boundingBox();
    assert.deepEqual(after, before, "new detail keeps exactly the displayed preview frame");
    assert.ok(await sharp.evaluate((img) => img.naturalWidth === 1200 && img.naturalHeight === 675));
    assert.ok(
      await cardFrame(8).locator(".v-phone-portrait-image.is-ready").count(),
      "the previous card keeps its decoded image",
    );
    await cardFrame(3).locator(".v-phone-portrait-image.is-ready").waitFor();
    await page.getByRole("button", { name: "Previous card", exact: true }).click();
    await page.waitForFunction(() =>
      document.querySelector("#v-phone-card-position")?.textContent?.startsWith("1/"),
    );
    assert.ok(await cardFrame(8).locator(".v-phone-portrait-image.is-ready").count());
    assert.equal(sharpRequests.length, 3, "going back does not recreate or refetch loaded images");
    assert.deepEqual(
      await page
        .locator("#v-empire .v-portrait")
        .evaluateAll((arts) =>
          arts.map((art) => art.querySelector(".v-phone-portrait-image")?.src ?? "none"),
        ),
      ["none"],
      "board cards keep the atlas",
    );
    for (let id = 0; id < 36; id++) {
      assert.ok(existsSync(join(root, "dist", "phone-art", "card-" + id + ".webp")), "missing card " + id);
    }
  } finally {
    await context.close();
  }
}

async function checkPhoneOperator(browser, url) {
  for (const width of [320, 390, 430]) {
    const context = await browser.newContext({
      viewport: { width, height: width === 320 ? 650 : 844 },
      isMobile: true,
      hasTouch: true,
      reducedMotion: "reduce",
    });
    try {
      const page = await context.newPage();
      await page.goto(url);
      await page.locator('[data-action="opening"]').click();
      await checkLandscape(page.locator(".v-opening-choice .v-portrait"), "starter cards");
      await page.locator('[data-action="choose-opening"][data-id="0"]').click();
      await page.locator("#v-game-board").waitFor();
      await page.evaluate(() => {
        const key = "city-of-vice-save-v1";
        const saved = JSON.parse(localStorage.getItem(key));
        const game = saved.game;
        game.current = 0;
        game.phase = "play";
        game.players[0].active = [0, 32];
        game.players[0].hand = [1, 2, 25];
        game.players[0].res.Yellow = 2;
        game.players[1].active = [3, 22, 4, 24, 5];
        game.players[1].hand = [];
        game.deck = Array.from({ length: 36 }, (_, id) => id).filter(
          (id) => ![0, 1, 2, 3, 4, 5, 22, 24, 25, 32].includes(id),
        );
        game.discard = [];
        localStorage.setItem(key, JSON.stringify(saved));
      });
      await page.reload();
      await page.locator('[data-action="resume"]').click();
      assert.equal(await page.locator('#v-hand [data-card-id="1"] .v-suit:visible').count(), 1);
      assert.equal(await page.locator('#v-hand [data-card-id="25"] .v-suit:visible').count(), 2);
      await page.getByRole("button", { name: "Board", exact: true }).click();
      await page.locator('[aria-controls="v-empire-details"]').click();
      assert.equal(
        await page.locator('#v-empire [data-distributor-crew="The Docks"] [data-card-id]').count(),
        1,
      );
      assert.deepEqual(
        await page
          .locator('#v-rival-cards [data-distributor-crew="Club Circuit"] [data-card-id]')
          .evaluateAll((cards) => cards.map((c) => c.dataset.cardId)),
        ["3", "4", "5"],
      );
      assert.equal(await page.locator('#v-rival-cards .v-other-active [data-card-id="24"]').count(), 1);
      const active = page.locator('#v-empire [data-card-id="0"]');
      assert.equal(await active.locator(".v-suit:visible").count(), 1);
      assert.equal(await active.locator(".v-phone-number:visible").innerText(), "+1");
      await page.getByRole("button", { name: "Hand", exact: true }).click();
      const choice = page.locator('#v-hand [data-action="inspect"][data-id="1"]');
      await choice.click();
      const fullArt = page.locator("#v-decision img.v-full-card-portrait");
      await fullArt.waitFor({ state: "visible" });
      const nativeSize = await fullArt.evaluate(async (image) => {
        await image.decode();
        return [image.naturalWidth, image.naturalHeight];
      });
      assert.deepEqual(nativeSize, [960, 1036], "use the restored uncropped card, not the compressed atlas");
      const fitted = await fullArt.boundingBox();
      assert.ok(fitted && Math.abs(fitted.width / fitted.height - nativeSize[0] / nativeSize[1]) < 0.02);
      for (const name of ["Type", "Resource", "Activation cost", "Income"]) {
        assert.ok(await page.locator(".v-inspect-stats").getByText(name, { exact: true }).isVisible());
      }
      await page.locator('#v-decision [data-action="crew"]').click();
      const crewRows = page.locator("#v-decision .v-crew-member");
      assert.equal(await crewRows.count(), 3);
      await checkLandscape(crewRows, "crew member buttons");
      await checkLandscape(crewRows.locator(".v-portrait"), "crewmate portraits");
      const rows = await crewRows.evaluateAll((items) =>
        items.map((item) => {
          const bounds = item.getBoundingClientRect();
          const art = item.querySelector(".v-portrait").getBoundingClientRect();
          const copy = item.querySelector(".v-crew-member-copy").getBoundingClientRect();
          return {
            x: bounds.x,
            y: bounds.y,
            width: bounds.width,
            height: bounds.height,
            sideBySide:
              copy.x >= art.right &&
              getComputedStyle(item.querySelector(".v-crew-member-copy")).display === "grid",
          };
        }),
      );
      assert.ok(
        rows.every(
          (row, i) =>
            row.x === rows[0].x &&
            row.width === rows[0].width &&
            row.width > row.height * 3 &&
            row.sideBySide &&
            (i === 0 || row.y > rows[i - 1].y),
        ),
      );

      await page.getByRole("button", { name: "Close", exact: true }).click();
      const operatorsTab = page.getByRole("button", { name: "Operators, 1 active", exact: true });
      assert.equal(await operatorsTab.isVisible(), true, "active operators are visible from the hand");
      await page.getByRole("button", { name: "Board", exact: true }).click();
      assert.equal(await operatorsTab.isVisible(), true, "the operator tab stays visible from the board");
      assert.equal(
        await page.locator("#v-operators-section").isVisible(),
        false,
        "operators have a separate view",
      );
      await operatorsTab.click();
      await checkLandscape(
        page.locator("#v-operators .v-character, #v-operators .v-portrait"),
        "operator slots",
      );
      await page.locator('#v-operators [data-action="operator"][data-id="32"]').click();
      await checkLandscape(
        page.locator("#v-decision .v-target, #v-decision .v-target .v-portrait"),
        "target choices",
      );
      assert.deepEqual(
        await page
          .locator('#v-decision [data-distributor-crew="Club Circuit"] [data-action="target"]')
          .evaluateAll((cards) => cards.map((c) => c.dataset.id)),
        ["3", "4", "5"],
      );
      assert.equal(
        await page.locator('#v-decision [data-distributor-crew="Hill Country"] [data-id="22"]').isVisible(),
        true,
      );
      await page.locator('#v-decision [data-action="target"][data-id="3"]').click();
      const affected = page.locator("#v-decision .v-affected-card");
      assert.equal(await affected.count(), 3, "the test exercises a whole affected crew");
      await checkLandscape(
        page.locator("#v-decision .v-affected-card, #v-decision .v-affected-card .v-portrait"),
        "victim preview",
      );
      const confirm = page.locator('#v-decision [data-action="operator-confirm"]');
      assert.equal(await confirm.locator(".v-phone-label").innerText(), "Use");
      await confirm.click();
      await page.locator("#v-operator-fx").waitFor();
      assert.equal(await page.locator(".v-fx-target").count(), 3);
      await checkLandscape(page.locator(".v-fx-target, .v-fx-target .v-portrait"), "victim results");
      if (width === 390 && process.env.OPERATOR_SCREENSHOT) {
        await page.screenshot({ path: process.env.OPERATOR_SCREENSHOT, animations: "disabled" });
      }
      await page.locator('#v-operator-fx [data-action="operator-ok"]').click();
      await page.locator("#v-operator-fx").waitFor({ state: "hidden" });
      assert.equal(await page.getByRole("button", { name: "Operators", exact: true }).isVisible(), true);
      assert.equal(
        await page.locator("#v-operator-empty").isVisible(),
        true,
        "the empty operator bay remains accessible",
      );
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    } finally {
      await context.close();
    }
  }
}

async function checkZombieCards(browser, url, mobile) {
  const page = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    isMobile: mobile,
    reducedMotion: "reduce",
  });
  try {
    await page.goto(url);
    await page.locator("#v-layout").selectOption(mobile ? "mobile" : "desktop");
    await page.locator('[data-action="opening"]').click();
    await page.locator('[data-action="choose-opening"][data-id="0"]').click();
    await page.locator("#v-game-board").waitFor();
    await page.evaluate(() => {
      const key = "city-of-vice-save-v1";
      const saved = JSON.parse(localStorage.getItem(key));
      const game = saved.game;
      game.current = 0;
      game.phase = "play";
      game.players[0].active = [0, 30];
      game.players[0].hand = [];
      game.players[0].res.Yellow = 3;
      game.players[0].res.Green = 1;
      game.players[1].active = [3, 4];
      game.players[1].hand = [];
      game.deck = Array.from({ length: 36 }, (_, id) => id).filter((id) => ![0, 3, 4, 30].includes(id));
      game.discard = [];
      localStorage.setItem(key, JSON.stringify(saved));
    });
    await page.reload();
    await page.locator('[data-action="resume"]').click();
    if (mobile) await page.getByRole("button", { name: "Operators, 1 active", exact: true }).click();
    await page.locator('#v-operators [data-action="operator"][data-id="30"]').click();
    await page.locator('#v-decision [data-action="target"][data-id="3"]').click();
    await page.locator('#v-decision [data-action="operator-confirm"]').click();
    const victim = page.locator("#v-operator-fx .v-fx-target");
    await victim.waitFor();
    assert.equal(
      await victim.locator(".v-portrait-zombie").count(),
      0,
      "the hit keeps the victim's normal art",
    );
    assert.match(await victim.textContent(), /ELIMINATED/);
    await page.locator("#v-fx-ok").click();
    assert.equal(
      await page.locator("#v-roster .v-portrait-zombie").count(),
      0,
      "no catalog reveal after the hit",
    );
    // Put the killed card at the top, as on a later shuffle. Use the real draw UI.
    await page.evaluate(() => {
      const key = "city-of-vice-save-v1";
      const saved = JSON.parse(localStorage.getItem(key));
      saved.game.discard = saved.game.discard.filter((id) => id !== 3);
      saved.game.deck.push(3);
      localStorage.setItem(key, JSON.stringify(saved));
    });
    await page.reload();
    await page.locator('[data-action="resume"]').click();
    assert.equal(
      await page.locator("#v-roster .v-portrait-zombie").count(),
      0,
      "reloading does not spoil it",
    );
    await page.locator('[data-action="draw"]').click();
    await page.locator('[data-action="draw-confirm"]').click();
    const zombie = page.locator('#v-hand [data-card-id="3"] .v-portrait-zombie');
    await zombie.waitFor();
    const alternate = zombie.locator("img.v-undead-art");
    await alternate.evaluate((image) => image.decode());
    assert.equal(await alternate.evaluate((image) => image.naturalWidth >= 600), true);
    assert.equal(await alternate.evaluate((image) => getComputedStyle(image).filter), "none");
    assert.equal(await zombie.locator(".v-phone-portrait-image, .v-zombie-tag").count(), 0);
    assert.equal(await alternate.evaluate((image) => getComputedStyle(image).objectFit), "cover");
    if (mobile) {
      if (process.env.ZOMBIE_SCREENSHOT) await page.screenshot({ path: process.env.ZOMBIE_SCREENSHOT });
      await page.locator('#v-hand [data-action="inspect"][data-id="3"]').click();
      const full = page.locator("#v-decision img.v-full-card-portrait");
      assert.ok(await full.isVisible());
      const uncropped = await full.evaluate(async (image) => {
        await image.decode();
        const box = image.getBoundingClientRect();
        return Math.abs(box.width / box.height - image.naturalWidth / image.naturalHeight) < 0.02;
      });
      assert.ok(uncropped, "undead art is shown at its full native aspect ratio");
    } else {
      await page.locator('#v-hand [data-action="inspect"][data-id="3"]').click();
    }
    const toast = page.locator(".v-achievement-toast");
    assert.equal(await toast.textContent(), "", "viewing the zombie does not unlock the badge");
    await page.locator('#v-decision [data-action="activate"][data-id="3"]').click();
    await toast.getByText("Zombie Attack!", { exact: true }).waitFor();
    assert.equal(await toast.getAttribute("role"), "status");
    assert.equal(await toast.evaluate((node) => getComputedStyle(node).pointerEvents), "none");
    const achievement = () =>
      page.evaluate(() => JSON.parse(localStorage.getItem("city-of-vice-achievements-v1")));
    assert.deepEqual(await achievement(), { earned: ["zombie-attack"], winStreak: 0 });
    await page.reload();
    await page.locator('[data-action="resume"]').click();
    assert.equal(await toast.textContent(), "", "resuming does not replay the notification");
    assert.deepEqual(await achievement(), { earned: ["zombie-attack"], winStreak: 0 });
  } finally {
    await page.close();
  }
}

async function checkPhoneEndings(browser, url) {
  const dims = [
    { width: 320, height: 650 },
    { width: 390, height: 844 },
    { width: 430, height: 932 },
  ];
  for (const viewport of dims) {
    for (const win of [true, false]) {
      const context = await browser.newContext({
        viewport,
        isMobile: true,
        hasTouch: true,
        reducedMotion: "reduce",
      });
      try {
        const page = await context.newPage();
        await page.goto(url);
        await page.locator('[data-action="opening"]').click();
        await page.locator('[data-action="choose-opening"][data-id="0"]').click();
        await page.locator("#v-game-board").waitFor();
        await page.evaluate((win) => {
          const key = "city-of-vice-save-v1";
          const saved = JSON.parse(localStorage.getItem(key));
          const game = saved.game;
          game.current = 0;
          game.phase = "play";
          game.turn = 9;
          game.players[0].active = win ? [0, 3, 6, 9, 12, 15, 18, 21, 24, 25, 26] : [0];
          game.players[0].hand = win ? [8] : [1];
          game.players[0].res.Green = 1;
          game.players[1].active = win ? [22] : [22, 30];
          game.players[1].hand = [];
          game.players[1].res.Green = 3;
          const used = game.players.flatMap((p) => [...p.active, ...p.hand]);
          game.deck = Array.from({ length: 36 }, (_, id) => id).filter((id) => !used.includes(id));
          game.discard = [];
          saved.victoryWarnings = [true, false];
          localStorage.setItem(key, JSON.stringify(saved));
        }, win);
        await page.reload();
        await page.locator('[data-action="resume"]').click();
        const yourDealers = page.getByRole("progressbar", { name: "You: distributors", exact: true });
        const yourLegit = page.getByRole("progressbar", { name: "You: legit businesses", exact: true });
        const rivalDealers = page.getByRole("progressbar", { name: "Rival: distributors", exact: true });
        assert.equal(await yourDealers.innerText(), win ? "8/9" : "1/9");
        assert.equal(await yourLegit.innerText(), win ? "3/3" : "0/3");
        assert.equal(
          await rivalDealers.innerText(),
          "1/9",
          "an active operator does not count as a distributor",
        );
        if (win && viewport.width === 390 && process.env.GAUGE_SCREENSHOT) {
          await page.screenshot({ path: process.env.GAUGE_SCREENSHOT, animations: "disabled" });
        }
        if (win) await page.locator('#v-hand [data-action="activate"][data-id="8"]').click();
        else {
          await page.locator("#v-end").click();
          assert.equal(await waitForPlayerTurn(page), "over");
        }
        const end = page.locator("#v-lobby.v-ending");
        await end.waitFor();
        assert.equal(await end.locator("h1").innerText(), win ? "VICTORY" : "Brutal Defeat");
        if (win) {
          assert.match(await end.innerText(), /Model UN/, "expansion with all eight crews unlocks Model UN");
          assert.match(await text(page, ".v-achievement-toast"), /Model UN/);
        }
        const layout = await end.evaluate((pane) => {
          const box = pane.getBoundingClientRect();
          const mid = (rect) => rect.left + rect.width / 2;
          const offsets = [".v-lobby-art", ".v-lobby-copy", "h1", ".v-lobby-actions"].map((selector) =>
            Math.abs(mid(pane.querySelector(selector).getBoundingClientRect()) - mid(box)),
          );
          const copy = pane.querySelector(".v-lobby-copy").getBoundingClientRect();
          const buttons = [...pane.querySelectorAll(".v-lobby-actions button")].map((b) =>
            b.getBoundingClientRect(),
          );
          return {
            centered: offsets.every((diff) => diff < 1),
            text: getComputedStyle(pane.querySelector(".v-lobby-copy")).textAlign,
            fit: buttons.every((b) => b.left >= copy.left && b.right <= copy.right && b.height >= 44),
            paired:
              Math.abs(buttons[0].y - buttons[1].y) < 1 && Math.abs(buttons[0].width - buttons[1].width) < 1,
            fitsViewport: document.documentElement.scrollWidth <= innerWidth,
          };
        });
        assert.deepEqual(
          layout,
          { centered: true, text: "center", fit: true, paired: true, fitsViewport: true },
          (win ? "victory" : "defeat") + " centered at " + viewport.width,
        );
        assert.ok(await end.locator(".v-lobby-art").evaluate((img) => img.complete && img.naturalWidth > 0));
        if (viewport.width === 390 && process.env.ENDING_SCREENSHOT) {
          await page.screenshot({
            path: process.env.ENDING_SCREENSHOT + (win ? "-win.png" : "-defeat.png"),
            animations: "disabled",
          });
        }
      } finally {
        await context.close();
      }
    }
  }
}

async function checkRivalDoesNotStall(browser, url) {
  for (const event of ["operator", "warning"]) {
    const context = await browser.newContext({
      viewport: { width: 320, height: 650 },
      isMobile: true,
      hasTouch: true,
      reducedMotion: "reduce",
    });
    try {
      const page = await context.newPage();
      await page.goto(url);
      await page.locator('[data-action="opening"]').click();
      await page.locator('[data-action="choose-opening"][data-id="0"]').click();
      await page.locator("#v-game-board").waitFor();
      await page.evaluate((event) => {
        const key = "city-of-vice-save-v1";
        const saved = JSON.parse(localStorage.getItem(key));
        const game = saved.game;
        game.current = 0;
        game.phase = "play";
        game.players[0].active = event === "operator" ? [0, 4] : [22, 23];
        game.players[0].hand = [];
        game.players[1].active = event === "operator" ? [22, 30] : [0, 1, 2, 3, 4, 5, 6, 24, 25, 26];
        game.players[1].hand = event === "operator" ? [] : [8];
        game.players[1].res.Green = 1;
        const used = game.players.flatMap((p) => [...p.active, ...p.hand]);
        game.deck = Array.from({ length: 36 }, (_, id) => id).filter((id) => !used.includes(id));
        if (event === "warning") {
          const safeDraws = [30, 27, 28, 29];
          game.deck = [...game.deck.filter((id) => !safeDraws.includes(id)), ...safeDraws];
        }
        game.discard = [];
        localStorage.setItem(key, JSON.stringify(saved));
      }, event);
      await page.reload();
      await page.locator('[data-action="resume"]').click();
      await page.locator("#v-end").click();
      // Returning from a suspended phone tab can deliver more than one wake.
      await page.evaluate(() => {
        window.dispatchEvent(new Event("pageshow"));
        document.dispatchEvent(new Event("visibilitychange"));
      });
      const notice = page.locator(event === "operator" ? "#v-operator-fx" : "#v-victory-alert");
      await notice.waitFor({ state: "visible" });
      if (event === "operator") {
        assert.equal(await notice.evaluate((node) => node.parentElement?.id), "vice-smart");
      }
      // Intentionally do not press Continue/OK.
      await page.waitForFunction(
        () => {
          const saved = JSON.parse(localStorage.getItem("city-of-vice-save-v1") ?? "{}");
          return saved.game?.current === 0 && saved.game?.turn === 2;
        },
        null,
        { timeout: 9500 },
      );
      await notice.waitFor({ state: "hidden" });
      assert.equal(await page.locator("#v-end").isEnabled(), true);
      if (event === "operator") {
        const state = await page.evaluate(
          () => JSON.parse(localStorage.getItem("city-of-vice-save-v1")).game,
        );
        assert.equal(
          state.discard.filter((c) => c === 30).length,
          1,
          "the rival did not replay its operator",
        );
      }
    } finally {
      await context.close();
    }
  }
}

async function checkSymbolGuide(browser, url) {
  const context = await browser.newContext({ viewport: { width: 320, height: 820 }, isMobile: true });
  try {
    const page = await context.newPage();
    await page.goto(url);
    await page.locator('[data-action="opening"]').click();
    await page.locator('[data-action="choose-opening"][data-id="0"]').click();
    await page.locator('[data-view="tools"]').click();
    const guide = page.locator("#v-symbol-guide");
    await guide.locator("summary").click();
    assert.equal(await guide.locator(".v-suit").count(), 6);
    assert.equal(await guide.locator(".v-crew-mark").count(), 8);
    assert.ok(await guide.getByText("The Rust Belt", { exact: true }).isVisible());
    assert.equal(await guide.getByText("Pipeline", { exact: true }).count(), 0);
    assert.ok(await guide.getByText("Legit business", { exact: true }).isVisible());
    assert.equal(await guide.getByText("Killed portrait", { exact: true }).count(), 0);
    assert.ok(await guide.getByText("Full hand only. No cost or payout.", { exact: true }).isVisible());
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.equal(await page.locator('#v-city-map, [data-view="map"], [data-action="map-toggle"]').count(), 0);
  } finally {
    await context.close();
  }
}

async function checkOperatorSymbols(browser, url) {
  const page = await browser.newPage({ viewport: { width: 320, height: 840 }, isMobile: true });
  try {
    await page.goto(url);
    await page.locator("#v-layout").selectOption("mobile");
    await page.locator('[data-action="opening"]').click();
    assert.equal(await page.locator("#v-lobby .v-lobby-copy p").count(), 0);
    const note = page
      .locator(".v-opening-bonus-tip")
      .first()
      .getByText("With all 3 crew members active:", { exact: true });
    assert.equal(await note.isVisible(), false, "the rule stays inside the closed bonus details");
    const crewBonuses = page.locator(".v-opening-bonus-tip summary");
    assert.equal(await crewBonuses.count(), 8);
    assert.match(await crewBonuses.first().innerText(), /^Crew bonus/);
    await crewBonuses.first().click();
    await page.locator(".v-opening-bonus-tip[open] p").waitFor();
    assert.ok(await note.isVisible(), "the completion requirement appears with the bonus");
    assert.match(await page.locator(".v-opening-bonus-tip[open] p").innerText(), /draw two cards/);
    await crewBonuses.first().click();
    assert.equal(await page.locator(".v-opening-bonus-tip[open]").count(), 0);
    const nightShift = page.locator('.v-opening-crew-head [data-crew-mark="Night Shift"] svg');
    assert.equal(await nightShift.locator("ellipse").count(), 2, "Night Shift shows two music notes");
    const starPath = nightShift.locator(':scope > path[fill="currentColor"]');
    assert.equal(((await starPath.getAttribute("d")).match(/[Mm]/g) ?? []).length, 2);
    const gap = await nightShift.evaluate((svg) => {
      const stars = svg.querySelector(":scope > path").getBBox();
      const notes = svg.querySelector(":scope > g").getBBox();
      // Only the facing edge of the notes is stroked.
      return notes.y - (stars.y + stars.height) - 0.9;
    });
    assert.ok(gap > 1, "Midnight Notes keeps visible space between the stars and notes");
    const camper = page.locator('.v-opening-crew-head [data-crew-mark="Trailer Park"] svg');
    assert.match(await camper.locator("path").getAttribute("d"), /^M2.7 15.6V10A5/);
    assert.equal(await camper.locator("circle").count(), 1);
    const burbs = page.locator('.v-opening-crew-head [data-crew-mark="The Burbs"] svg');
    assert.match(await burbs.locator('path[fill="currentColor"]').getAttribute("d"), /^M3 15V8.4/);
    assert.match(await burbs.locator("path").last().getAttribute("d"), /^M16 9.5V2.3/);
    const hill = page.locator('.v-opening-crew-head [data-crew-mark="Hill Country"] svg');
    assert.match(await hill.locator("path").first().getAttribute("d"), /^M1.8 22.5Q12 13.7 22.2 22.5/);
    assert.equal(
      await hill.locator('path[fill="currentColor"]').count(),
      1,
      "the rounded hill has a windmill",
    );
    assert.equal(
      await hill.locator("path").count(),
      2,
      "the badge contains only the rounded hill and windmill",
    );
    await page.locator('[data-action="choose-opening"][data-id="0"]').click();
    await page.evaluate(() => {
      const key = "city-of-vice-save-v1";
      const saved = JSON.parse(localStorage.getItem(key));
      const g = saved.game;
      g.phase = "play";
      g.players[0].active = [0, 31];
      g.players[0].hand = [30, 32, 34];
      g.players[1].active = [22];
      g.players[1].hand = [];
      g.discard = [];
      g.deck = Array.from({ length: 36 }, (_, i) => i).filter((id) => ![0, 22, 30, 31, 32, 34].includes(id));
      localStorage.setItem(key, JSON.stringify(saved));
    });
    await page.reload();
    await page.locator('[data-action="resume"]').click();
    const shapes = new Set();
    for (const [id, effect] of [
      [30, "kill"],
      [32, "coerce"],
      [34, "buy"],
    ]) {
      const mark = page
        .locator('#v-hand [data-card-id="' + id + '"] [data-operator-effect="' + effect + '"]:visible')
        .first();
      assert.ok(await mark.isVisible());
      const shape = await mark.locator("path").first().getAttribute("d");
      if (effect === "buy") assert.ok(shape.startsWith("M2 6l4 1-2 10-3-1"), "Fixer uses the F12 handshake");
      shapes.add(shape);
    }
    assert.equal(shapes.size, 3, "each effect has its own shape");
    await page.locator('[data-view="operators"]').click();
    const hitman = page.locator('#v-operators [data-card-id="31"] .v-operator-effect:visible');
    assert.equal(await hitman.innerText(), "Kill");
    assert.equal(await hitman.locator('[data-operator-effect="kill"]').isVisible(), true);
    await page.locator('[data-view="tools"]').click();
    const legend = page.locator("#v-symbol-guide");
    await legend.locator("summary").click();
    for (const title of ["Hitman", "Ruffian", "Fixer", "Steal a distributor", "Swap"]) {
      assert.ok(await legend.getByText(title, { exact: true }).isVisible());
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  } finally {
    await page.close();
  }
}

async function checkHandCrewSwap(browser, url) {
  const page = await browser.newPage({ viewport: { width: 320, height: 844 }, isMobile: true });
  try {
    await page.goto(url);
    await page.locator('[data-action="opening"]').click();
    await page.locator('[data-action="choose-opening"][data-id="0"]').click();
    const saveKey = "city-of-vice-save-v1";
    await page.evaluate((key) => {
      const s = JSON.parse(localStorage.getItem(key));
      const g = s.game;
      g.phase = "play";
      g.players[0].active = [12, 13];
      g.players[0].hand = [14, 24];
      Object.assign(g.players[0].res, { Green: 4, Black: 2, Yellow: 2 });
      g.players[1].active = [0];
      g.players[1].hand = [];
      g.discard = [];
      g.deck = Array.from({ length: 36 }, (_, id) => id).filter((id) => ![0, 12, 13, 14, 24].includes(id));
      localStorage.setItem(key, JSON.stringify(s));
    }, saveKey);
    await page.reload();
    await page.locator('[data-action="resume"]').click();
    const swap = page.locator("#v-swap");
    const tab = (v) => page.locator('.v-phone-nav [data-view="' + v + '"]');
    const tracker = page.locator("#v-hand-crew-tracker");
    const rust = tracker.getByRole("group", { name: /The Rust Belt/ });
    assert.ok(await tracker.isVisible());
    assert.ok(
      await tracker.getByRole("heading", { name: "Your active distributors", exact: true }).isVisible(),
    );
    assert.ok(await rust.locator('[data-crew-mark="The Rust Belt"]').isVisible());
    assert.equal(await rust.locator(".v-suit").count(), 2);
    assert.equal(await tracker.locator('[data-id="24"]').count(), 0);

    for (const [id, name] of [
      [12, "Cinder Briggs"],
      [13, "Dwight Waters"],
    ]) {
      const icon = rust.locator('[data-action="inspect"][data-id="' + id + '"]');
      const bounds = await icon.boundingBox();
      assert.ok(bounds && bounds.width >= 44 && bounds.height >= 44);
      await icon.click();
      assert.equal(await text(page, "#v-decision-title"), name);
      const portrait = page.locator("#v-decision .v-full-card-portrait");
      await portrait.waitFor({ state: "visible" });
      assert.ok(
        await portrait.evaluate(async (img) => {
          await img.decode();
          return img.naturalWidth > 500;
        }),
      );
      await page.locator('#v-decision [data-action="close"]').click();
    }
    assert.equal(
      await rust.locator('.v-suit[aria-label="Speederol"]').count(),
      0,
      "in-hand member is absent",
    );
    assert.equal(
      await tracker.getByRole("group", { name: /The Docks/ }).count(),
      0,
      "rival members are absent",
    );
    assert.ok(!(await rust.innerText()).match(/[A-Za-z]/), "crew tracker exposes no visible names");
    assert.equal(await swap.isVisible(), false, "two active crew members do not unlock Swap");
    const bonuses = page.locator("#v-hand-bonuses");
    assert.equal(await bonuses.isVisible(), false, "no crew bonus section for a partial crew");
    const cap = page.locator("#v-distributor-limit");
    assert.equal(await cap.isVisible(), false);
    await page.locator('#v-hand [data-action="activate"][data-id="14"]').click();
    assert.equal(await page.locator("#v-hand-bonuses #v-swap").isEnabled(), true);
    assert.equal(await rust.locator(".v-suit").count(), 3);
    assert.ok(await rust.locator('.v-suit[aria-label="Speederol"]').isVisible());
    await bonuses.getByRole("button", { name: "The Rust Belt bonus" }).click();
    assert.ok(
      await page.locator("#v-decision .v-crew-member").first().isVisible(),
      "bonuses still open crew info",
    );
    await page.locator('#v-decision [data-action="close"]').click();
    assert.match(await cap.innerText(), /3\/3 distributor slots full.*Activate a legit business for 3 more/);
    await swap.click();
    assert.match(await text(page, "#v-decision"), /swap one of your active distributors.*No resource cost/);
    await tab("tools").click();
    assert.equal(await swap.isVisible(), false);
    assert.equal(await page.locator("#v-trade").isVisible(), false);
    assert.equal(await page.locator("#v-decision").isVisible(), false);
    await tab("board").click();
    assert.equal(await swap.isVisible(), false);
    await tab("hand").click();
    await swap.click();
    const own = page.locator(
      '[data-distributor-crew="The Rust Belt"] [data-action="swap-own"][data-id="12"]',
    );
    assert.ok(await own.locator('.v-suit[aria-label="Tar"]').isVisible());
    assert.ok(await own.locator('[data-crew-mark="The Rust Belt"]').isVisible());
    await own.click();
    assert.equal(await own.getAttribute("aria-pressed"), "true");
    const rival = page.locator('[data-action="swap-confirm"][data-id="0"]');
    assert.ok(await rival.locator('.v-swap-identity .v-suit[aria-label="Leaf"]').isVisible());
    assert.ok(await rival.locator('[data-crew-mark="The Docks"]').isVisible());
    assert.equal(await rival.locator(".v-swap-cost").count(), 0);
    await rival.click();
    const game = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).game, saveKey);
    assert.deepEqual(game.players[0].active, [0, 13, 14]);
    assert.deepEqual(game.players[1].active, [12]);
    assert.equal(game.players[0].res.Green, 4);
    assert.equal(game.players[0].res.Black, 2);
    assert.equal(await swap.isVisible(), false, "breaking the crew hides Swap again");
    assert.equal(await bonuses.isVisible(), false, "losing the only complete crew hides its section");
    assert.equal(await rust.locator(".v-suit").count(), 2);
    assert.equal(
      await rust.locator('.v-suit[aria-label="Tar"]').count(),
      0,
      "lost members leave no placeholder",
    );
    assert.equal(await tracker.getByRole("group", { name: /The Docks/ }).count(), 1);
    await page.locator('#v-hand [data-action="activate"][data-id="24"]').click();
    await page.locator('[data-action="generic-pick"][data-color="Green"]').click();
    await page.locator('[data-action="generic-confirm"]').click();
    assert.equal(await cap.isVisible(), false, "a legit business opens three slots and clears the cue");
    assert.equal(await tracker.locator('[data-id="24"]').count(), 0, "active legit businesses are off Hand");
    await tab("board").click();
    await page.locator('[data-action="mobile-fold"][aria-controls="v-empire-details"]').click();
    assert.ok(
      await page.locator('#v-empire [data-card-id="24"]').isVisible(),
      "the active business is still on Board",
    );
  } finally {
    await page.close();
  }
}

async function checkStockpileTrade(browser, url) {
  for (const hillCountry of [false, true]) {
    const page = await browser.newPage({ viewport: { width: 320, height: 844 }, isMobile: true });
    try {
      const rate = hillCountry ? 2 : 4;
      await page.goto(url);
      await page.locator("#v-layout").selectOption("mobile");
      await page.locator('[data-action="opening"]').click();
      await page.locator('[data-action="choose-opening"][data-id="0"]').click();
      await page.evaluate(
        ({ hillCountry, rate }) => {
          const key = "city-of-vice-save-v1";
          const saved = JSON.parse(localStorage.getItem(key));
          const game = saved.game;
          game.phase = "play";
          game.players[0].active = hillCountry ? [21, 22, 23] : [0];
          game.players[0].hand = [];
          game.players[0].res.Green = rate;
          game.players[0].res.Blue = 0;
          game.players[1].active = [1];
          game.players[1].hand = [];
          game.discard = [];
          const used = game.players.flatMap((p) => p.active);
          game.deck = Array.from({ length: 36 }, (_, id) => id).filter((id) => !used.includes(id));
          localStorage.setItem(key, JSON.stringify(saved));
        },
        { hillCountry, rate },
      );
      await page.reload();
      await page.locator('[data-action="resume"]').click();
      const source = page.locator('[data-action="stockpile-trade"][data-color="Green"]');
      const destination = page.locator('[data-action="stockpile-trade"][data-color="Blue"]');
      assert.ok(await destination.isDisabled(), "resources without enough stock cannot start a trade");
      const title = page.getByRole("heading", { name: "Your resources", exact: true });
      const labelBox = await title.boundingBox();
      const sourceBox = await source.boundingBox();
      assert.ok(labelBox && sourceBox && labelBox.y + labelBox.height <= sourceBox.y);
      assert.ok(sourceBox.height >= 44);
      await source.click();
      assert.match(
        await page.locator(".v-stockpile-prompt").innerText(),
        new RegExp("Trade " + rate + " Leaf"),
      );
      assert.equal(await destination.getAttribute("aria-label"), "Get 1 Crystal for " + rate + " Leaf");
      assert.equal(await source.getAttribute("aria-pressed"), "true");
      await page.getByRole("button", { name: "Cancel trade", exact: true }).click();
      assert.ok(!(await page.locator(".v-stockpile-prompt").count()));
      assert.equal(await source.locator("strong").innerText(), String(rate), "cancel does not spend");
      await source.click();
      await destination.click();
      assert.equal(await source.locator("strong").innerText(), "0");
      assert.equal(await destination.locator("strong").innerText(), "1");
      assert.ok(!(await page.locator(".v-stockpile-prompt").count()));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.reload();
      await page.locator('[data-action="resume"]').click();
      assert.equal(await destination.locator("strong").innerText(), "1", "the trade is saved");
    } finally {
      await page.close();
    }
  }
}

async function checkCrewMultiTarget(browser, url) {
  for (const [crew, opId, width] of [
    [[3, 4, 5], 30, 390],
    [[18, 19, 20], 34, 1440],
  ]) {
    const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: width < 600 });
    try {
      const page = await context.newPage();
      await page.goto(url);
      await page.locator('[data-action="show-rules"]').click();
      assert.match(await text(page, "#v-lobby"), /return it to your hand instead/);
      await page.locator('#v-lobby [data-action="main-menu"]').click();
      await page.locator('[data-action="opening"]').click();
      await page.locator('[data-action="choose-opening"][data-id="0"]').click();
      await page.locator("#v-game-board").waitFor();
      const saveKey = "city-of-vice-save-v1";
      await page.evaluate(
        ({ key, crew, opId }) => {
          const saved = JSON.parse(localStorage.getItem(key));
          const game = saved.game;
          game.phase = "play";
          game.players[0].active = [...crew, opId];
          game.players[0].hand = [];
          game.players[0].res.Green = opId === 30 ? 1 : 4;
          game.players[0].res.Black = 1;
          game.players[1].active = [0, 1, 8, 24];
          game.players[1].hand = [];
          game.deck = Array.from({ length: 36 }, (_, i) => i).filter(
            (i) => ![...crew, opId, 0, 1, 8, 24].includes(i),
          );
          game.discard = [];
          localStorage.setItem(key, JSON.stringify(saved));
        },
        { key: saveKey, crew, opId },
      );
      await page.reload();
      await page.locator('[data-action="resume"]').click();
      if (width < 600) await page.locator('[data-view="operators"]').click();
      await page.locator('#v-operators [data-action="operator"][data-id="' + opId + '"]').click();
      await page.locator('#v-decision [data-action="target"][data-id="0"]').click();
      const secondGreen = page.locator('[data-action="operator-add-target"][data-id="8"]');
      const secondBlack = page.locator('[data-action="operator-add-target"][data-id="1"]');
      assert.equal(await secondGreen.isEnabled(), opId === 34);
      assert.equal(await secondBlack.isEnabled(), opId === 30);
      const second = opId === 30 ? secondBlack : secondGreen;
      await second.click();
      assert.equal(await page.locator("#v-decision .v-affected-card").count(), 2);
      await page.locator('[data-action="operator-remove-target"]').click();
      assert.equal(await page.locator("#v-decision .v-affected-card").count(), 1);
      await second.click();
      await page.locator('[data-action="operator-confirm"]').click();
      await page.locator("#v-fx-ok").waitFor();
      const game = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).game, saveKey);
      assert.ok(game.discard.includes(opId));
      if (opId === 30) assert.deepEqual(game.zombieIds, [0, 1]);
      else assert.deepEqual(game.players[0].hand, [0, 8]);
    } finally {
      await context.close();
    }
  }
}

async function checkFreeHandDiscard(browser, url) {
  for (const width of [320, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: width < 500 });
    try {
      const page = await context.newPage();
      await page.goto(url);
      await page.locator('[data-action="opening"]').click();
      await page.locator('[data-action="choose-opening"][data-id="0"]').click();
      await page.locator("#v-game-board").waitFor();
      const saved = (update) => page.evaluate(update, "city-of-vice-save-v1");
      const before = await saved((key) => {
        const session = JSON.parse(localStorage.getItem(key));
        const game = session.game;
        game.phase = "play";
        game.players[0].active = [0];
        game.players[0].hand = [1, 2, 3, 4, 5, 24, 30];
        game.players[0].res.Green = 10;
        game.players[1].active = [22];
        game.players[1].hand = [];
        const used = game.players.flatMap((p) => [...p.active, ...p.hand]);
        game.deck = Array.from({ length: 36 }, (_, id) => id).filter((id) => !used.includes(id));
        game.discard = [];
        localStorage.setItem(key, JSON.stringify(session));
        return game;
      });
      await page.reload();
      await page.locator('[data-action="resume"]').click();
      assert.ok(await page.locator("#v-draw").isDisabled(), "full hand blocks drawing");
      assert.ok(
        await page.locator('#v-hand [data-action="cash"][data-id="1"]').isDisabled(),
        "full bank blocks cashing",
      );
      const discard = page.locator('#v-hand [data-action="discard"][data-id="1"]');
      assert.equal(await discard.evaluate((button) => getComputedStyle(button).borderTopStyle), "dashed");
      await page.locator('#v-hand [data-action="inspect"][data-id="1"]').click();
      assert.ok(await page.locator('#v-decision [data-action="discard"][data-id="1"]').isEnabled());
      await page.locator('#v-decision [data-action="discard"][data-id="1"]').click();
      assert.match(await text(page, "#v-decision"), /No cost. No resources gained./);
      const identity = page.locator('#v-decision-title [data-card-identity="1"]');
      assert.ok(await identity.locator('.v-suit[aria-label="Tar"]').isVisible());
      assert.ok(await identity.locator(".v-crew-mark").isVisible());
      await page.locator('#v-decision [data-action="discard-confirm"]').click();
      const after = await saved((key) => JSON.parse(localStorage.getItem(key)).game);
      assert.deepEqual(after.players[0].hand, before.players[0].hand.slice(1));
      assert.deepEqual(after.players[0].res, before.players[0].res);
      assert.deepEqual(after.discard, [1]);
      assert.ok(await page.locator('#v-message [data-card-identity="1"] .v-suit').isVisible());
      assert.equal(after.turn, before.turn);
      assert.equal(await page.locator("#v-draw").isEnabled(), true, "discard makes room to draw");
      assert.equal(
        await page.locator('#v-hand [data-action="discard"]').count(),
        0,
        "hidden below hand limit",
      );
      await page.locator('#v-hand [data-action="inspect"][data-id="2"]').click();
      assert.equal(
        await page.locator('#v-decision [data-action="discard"]').count(),
        0,
        "also hidden in inspector",
      );
    } finally {
      await context.close();
    }
  }
}

const dist = join(root, "dist");
const standalone = join(root, "dist-standalone", "index.html");
for (const path of [join(dist, "index.html"), standalone])
  if (!existsSync(path)) throw new Error(`${path} is missing. Run "npm run build" first.`);

const server = await serve(dist);
const browser = await chromium.launch();
try {
  const hosted = `http://127.0.0.1:${server.address().port}${SUBDIRECTORY}`;
  await playThrough(browser, hosted, { offline: false });
  console.log("ok  hosted build       " + hosted);
  await checkPhone(browser, hosted);
  console.log("ok  phone layouts      320px, 390px, 430px");
  await checkOperatorSymbols(browser, hosted);
  console.log("ok  Midnight Notes and distinct operator symbols");
  await checkSymbolGuide(browser, hosted);
  console.log("ok  Symbols guide, all six resources and eight crews, no map tab");
  await checkSharpPhonePortraits(browser, hosted);
  console.log("ok  36 HD phone cards; focused loading and desktop fallback");
  await checkPhoneOperator(browser, hosted);
  console.log("ok  landscape operator and victim rows at all three phone widths");
  await checkZombieCards(browser, hosted, true);
  await checkZombieCards(browser, hosted, false);
  console.log("ok  undead art stays hidden until a visible redraw on phone and desktop");
  await checkPhoneEndings(browser, hosted);
  console.log("ok  centered victory and defeat at 320px, 390px, 430px");
  await checkRivalDoesNotStall(browser, hosted);
  console.log("ok  rival automatically continues after operator results and warnings");
  await checkFreeHandDiscard(browser, hosted);
  console.log("ok  free discard on phone and desktop with full hand and resource bank");
  await checkHandCrewSwap(browser, hosted);
  console.log("ok  Rust Belt Swap unlocks on Hand and stays out of Tools");
  await checkStockpileTrade(browser, hosted);
  console.log("ok  stockpile trades at 4:1 and 2:1, cancellation and reload");
  await checkCrewMultiTarget(browser, hosted);
  console.log("ok  Club Circuit and Arts District double-target abilities");
  await playThrough(browser, pathToFileURL(standalone).href, { offline: true });
  console.log("ok  standalone build   dist-standalone/index.html");
} finally {
  await browser.close();
  server.close();
}
