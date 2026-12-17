import assert from "node:assert/strict";

export async function checkCityMap(browser, url) {
  for (const width of [320, 1440]) {
    const mobile = width < 500;
    const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: mobile });
    try {
      const page = await context.newPage();
      await page.goto(url);
      await page.locator('[data-action="opening"]').click();
      await page.locator('[data-action="choose-opening"][data-id="0"]').click();
      await page.locator("#v-game-board").waitFor();
      await page.evaluate(() => {
        const key = "city-of-vice-save-v1";
        const session = JSON.parse(localStorage.getItem(key));
        const game = session.game;
        game.phase = "play";
        game.players[0].active = [12, 13, 14];
        game.players[0].hand = [25];
        game.players[0].res = { Green: 2, Blue: 2, Black: 2, White: 0, Yellow: 0, Purple: 0 };
        game.players[1].active = [0];
        game.players[1].hand = [4];
        game.deck = Array.from({ length: 36 }, (_, id) => id).filter(
          (id) => ![0, 4, 12, 13, 14, 25].includes(id),
        );
        game.discard = [];
        localStorage.setItem(key, JSON.stringify(session));
      });
      await page.reload();
      await page.locator('[data-action="resume"]').click();
      const nav = (view) => page.locator('[data-action="phone-view"][data-view="' + view + '"]');
      const mapTab = mobile ? nav("map") : page.locator('[data-action="map-toggle"]');
      const notMap = mobile ? nav("hand") : mapTab;
      const map = page.locator("#v-city-map");
      const owner = (id) =>
        map.locator('[data-map-card="' + id + '"] [data-map-owner]').getAttribute("data-map-owner");
      await mapTab.click();
      assert.equal(await map.isVisible(), true);
      assert.equal(await map.locator("[data-map-card]").count(), 30, "all distributor and legit sites");
      assert.equal(await owner(0), "rival");
      assert.equal(await owner(12), "you");
      assert.equal(await owner(4), "unclaimed", "no rival hand is exposed");
      assert.equal(await owner(25), "unclaimed", "being held in hand is not control");
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true,
        "no horizontal overflow at " + width,
      );
      const docks = map.getByRole("button", { name: /^The Docks/ });
      await docks.click();
      assert.equal(await docks.getAttribute("aria-pressed"), "true");
      assert.equal(await map.locator("[data-map-card]").count(), 3);
      await map.getByRole("button", { name: "All sites" }).click();
      assert.equal(await map.locator("[data-map-card]").count(), 30);
      if (mobile) await nav("tools").click();
      else await notMap.click();
      await page.locator("#v-swap").click();
      await page.locator('[data-action="swap-own"][data-id="12"]').click();
      await page.locator('[data-action="swap-confirm"][data-id="0"]').click();
      await mapTab.click();
      assert.equal(await owner(0), "you", "the map tracks the newly acquired distributor");
      assert.equal(await owner(12), "rival", "the map tracks the newly relinquished distributor");
      await notMap.click();
      await page.locator('#v-hand [data-action="activate"][data-id="25"]').click();
      await page.locator('[data-action="generic-pick"][data-color="Green"]').click();
      await page.locator('[data-action="generic-confirm"]').click();
      await mapTab.click();
      assert.equal(await owner(25), "you", "an activated legit business becomes controlled");
    } finally {
      await context.close();
    }
  }
}
