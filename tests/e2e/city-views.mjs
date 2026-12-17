import assert from "node:assert/strict";

export async function checkCityViews(browser, url) {
  const context = await browser.newContext({
    viewport: { width: 320, height: 780 },
    isMobile: true,
    reducedMotion: "reduce",
  });
  try {
    const page = await context.newPage();
    await page.goto(url);
    await page.locator("#v-layout").selectOption("mobile");
    await page.locator('[data-action="opening"]').click();
    await page.locator('[data-action="choose-opening"][data-id="0"]').click();
    await page.locator("#v-game-board").waitFor();
    await page.evaluate(() => {
      const key = "city-of-vice-save-v1";
      const session = JSON.parse(localStorage.getItem(key));
      const g = session.game;
      g.current = 0;
      g.phase = "play";
      g.players[0].active = [0, 30, 34];
      g.players[0].hand = [24];
      g.players[0].res.Green = 2;
      g.players[0].res.Blue = 2;
      g.players[0].res.Yellow = 2;
      g.players[1].active = [3, 4, 5];
      g.players[1].hand = [8];
      const used = g.players.flatMap((side) => [...side.active, ...side.hand]);
      g.deck = Array.from({ length: 36 }, (_, i) => i).filter((id) => !used.includes(id));
      g.discard = [];
      localStorage.setItem(key, JSON.stringify(session));
    });
    await page.reload();
    await page.locator('[data-action="resume"]').click();
    const tab = (view) => page.locator('[data-action="phone-view"][data-view="' + view + '"]');
    const owner = (id) =>
      page
        .locator('#v-city-map [data-map-card="' + id + '"] [data-map-owner]')
        .getAttribute("data-map-owner");
    const showAll = async () => {
      await tab("map").click();
      await page.locator('#v-city-map [data-action="map-district"][data-id="8"]').click();
    };
    await tab("tools").click();
    await page.locator("#v-trade").waitFor();
    assert.ok(await page.locator("#v-rules summary").isVisible(), "rules stay easy to find");
    await showAll();
    assert.equal(await owner(4), "rival");
    assert.equal(await owner(8), "unclaimed", "rival hand does not show as rival-controlled");
    assert.equal(await owner(24), "unclaimed", "unactivated legit business is not controlled");

    const use = async (op, target) => {
      await tab("operators").click();
      await page.locator('#v-operators [data-action="operator"][data-id="' + op + '"]').click();
      await page.locator('#v-decision [data-action="target"][data-id="' + target + '"]').click();
      await page.locator('#v-decision [data-action="operator-confirm"]').click();
      await page.locator("#v-operator-fx").waitFor();
    };
    const closeResult = async () => {
      await page.locator('#v-operator-fx [data-action="operator-ok"]').click();
      await page.locator("#v-operator-fx").waitFor({ state: "hidden" });
    };
    await use(34, 4);
    assert.equal(await page.locator("#v-operator-fx .v-portrait-zombie").count(), 0);
    await closeResult();
    await showAll();
    assert.equal(await owner(4), "you", "the same map site changes ownership after a transfer");
    await use(30, 3);
    await page.locator("#v-operator-fx .v-fx-target .v-portrait-zombie").waitFor();
    await closeResult();
    await showAll();
    assert.equal(await owner(3), "unclaimed", "the eliminated rival site loses its owner");
    const game = await page.evaluate(() => JSON.parse(localStorage.getItem("city-of-vice-save-v1")).game);
    assert.deepEqual(game.zombieIds, [3], "only the Hitman's victim was marked");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  } finally {
    await context.close();
  }
}
