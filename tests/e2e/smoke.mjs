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

/** Every visible atlas tile covers the frame without stretching the source. */
async function checkPortraits(tiles) {
  const frames = await tiles.evaluateAll((nodes) =>
    nodes
      .filter((node) => node.getClientRects().length > 0)
      .map((node) => {
        const frame = node.parentElement.getBoundingClientRect();
        const art = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        return {
          image: style.backgroundImage,
          covers: art.width >= frame.width - 1 && art.height >= frame.height - 1,
          uniform:
            Math.abs(art.width / art.height - Number(style.getPropertyValue("--v-portrait-ratio"))) < 0.01,
        };
      }),
  );
  assert.ok(frames.length > 0, "portraits are visible");
  assert.ok(
    frames.every((frame) => frame.image.includes("url(") && frame.covers && frame.uniform),
    "portrait art fills the frame at its native proportions",
  );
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
      const label = await text(page, endButton);
      if (/^End turn$|^Keep \d+ resources$/.test(label.trim())) return "play";
    }
    await page.waitForTimeout(60);
  }
  throw new Error("The rival's turn did not finish");
}

/** Follow all highlighted actions after collecting the opening income. */
async function finishTutorialHints(page) {
  await page.locator('#v-hand [data-action="activate"].v-tutorial-focus').click();
  assert.equal((await text(page, "#v-player-score")).trim(), "2 / 6");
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
  await page.locator('[data-action="operator-ok"]:enabled').click();
  assert.match(await text(page, "#v-tutorial-tip-title"), /buy a legit business/i);
  await page.locator('#v-hand [data-action="activate"].v-tutorial-focus').click();
  await page.locator('[data-action="generic-pick"].v-tutorial-focus').click();
  await page.locator('[data-action="generic-confirm"].v-tutorial-focus').click();
  await page.locator("#v-tutorial-done[open]").waitFor();
  assert.equal((await text(page, "#v-player-score")).trim(), "3 / 6");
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
  assert.match(await text(page, ".v-achievements-intro"), /0 of 16 earned/);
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
  await checkPortraits(page.locator(".v-opening-choice .v-portrait-art"));
  await page.locator('[data-action="choose-opening"][data-id="0"]').click();
  await page.locator("#v-game-board").waitFor();
  await checkPortraits(page.locator("#v-empire .v-portrait-art"));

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
    const hand = page.locator("#v-hand");
    assert.ok(await hand.evaluate((el) => el.scrollWidth > el.clientWidth), "hand scrolls at phone width");
    const bottom = page.locator(".v-turn-actions");
    await checkPortraits(hand.locator(".v-portrait-art"));
    assert.equal(await bottom.evaluate((el) => getComputedStyle(el).position), "fixed");
    if (width === 390) {
      const layout = page.locator("#v-layout");
      const turnBefore = await text(page, "#v-turn");
      await layout.selectOption("desktop");
      assert.equal(await bottom.evaluate((el) => getComputedStyle(el).position), "static");
      assert.equal(await page.locator("#v-empire").isVisible(), true);
      assert.equal(await text(page, "#v-turn"), turnBefore, "switching layout preserves the match");
      await layout.selectOption("mobile");
      assert.equal(await bottom.evaluate((el) => getComputedStyle(el).position), "fixed");
      await layout.selectOption("auto");
    }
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
    for (const id of ["v-empire-details", "v-rival-details"]) {
      const toggle = page.locator(`[aria-controls="${id}"]`);
      assert.equal(await page.locator("#" + id + " .v-mini-grid").isVisible(), false);
      await toggle.click();
      assert.equal(await toggle.getAttribute("aria-expanded"), "true");
      assert.equal(await page.locator("#" + id + " .v-mini-grid").isVisible(), true);
      await toggle.click();
      assert.equal(await page.locator("#" + id + " .v-mini-grid").isVisible(), false);
    }
    await page.locator("#v-end").click();
    await page.locator('#v-hand [data-action="activate"].v-tutorial-focus').waitFor();
    const snapshot = process.env.PHONE_SCREENSHOT;
    if (width === 390 && snapshot) {
      await hand.scrollIntoViewIfNeeded();
      await page.screenshot({ path: snapshot, animations: "disabled" });
    }
    if (width === 390) await finishTutorialHints(page);
    await context.close();
  }
}
async function checkClubCashing(browser, url) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
  try {
    const page = await context.newPage();
    await page.goto(url);
    await page.locator('[data-action="show-rules"]').click();
    assert.match(await text(page, "#v-lobby"), /would be killed or stolen/);
    await page.locator('#v-lobby [data-action="main-menu"]').click();
    await page.locator('[data-action="opening"]').click();
    await page.locator('[data-action="choose-opening"][data-id="0"]').click();
    await page.locator("#v-game-board").waitFor();
    const saveKey = "city-of-vice-save-v1";
    await page.evaluate((key) => {
      const saved = JSON.parse(localStorage.getItem(key));
      const game = saved.game;
      game.phase = "play";
      game.players[0].active = [3, 4, 5];
      game.players[0].hand = [24];
      game.players[1].active = [22];
      game.players[1].hand = [];
      game.deck = Array.from({ length: 36 }, (_, i) => i).filter((i) => ![3, 4, 5, 24, 22].includes(i));
      game.discard = [];
      localStorage.setItem(key, JSON.stringify(saved));
    }, saveKey);
    await page.reload();
    await page.locator('[data-action="resume"]').click();
    await page.locator('#v-hand [data-action="inspect"][data-id="24"]').click();
    await page.locator('#v-decision [data-action="cash"][data-id="24"]').click();
    const choices = page.locator("#v-decision [data-cash-choice]");
    assert.equal(await choices.count(), 2);
    await choices.nth(0).selectOption("Blue");
    await choices.nth(1).selectOption("Purple");
    await page.locator('[data-action="cash-confirm"]').click();
    const game = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).game, saveKey);
    assert.deepEqual(game.players[0].hand, []);
    assert.equal(game.players[0].res.Blue, 1);
    assert.equal(game.players[0].res.Purple, 1);
    assert.ok(game.discard.includes(24));
  } finally {
    await context.close();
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
  await checkClubCashing(browser, hosted);
  console.log("ok  Club Circuit cashing and Trailer Park wording");
  await playThrough(browser, pathToFileURL(standalone).href, { offline: true });
  console.log("ok  standalone build   dist-standalone/index.html");
} finally {
  await browser.close();
  server.close();
}
