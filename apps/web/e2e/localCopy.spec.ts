import { expect, type Page, test } from "@playwright/test";

import { reload } from "./reload.js";

/**
 * The heads-up for browsers that delete the data of sites nobody has opened in
 * a while. The suite runs with no sync API, so this browser always holds the
 * only copy.
 */
const SAFARI =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15";

const notice = (page: Page) => page.getByRole("complementary", { name: "Keeping your characters" });

/** Edit the sample, which makes it the player's own, and wait for the autosave. */
async function makeCharacter(page: Page) {
  await page.goto("/#/build");
  await expect(page.getByLabel("Character name")).toBeVisible({ timeout: 20_000 });
  await page.locator(".char-switcher-trigger").click();
  await page.getByRole("option", { name: /Kordrek Ironvein sample/ }).click();
  await expect(page.getByLabel("Character name")).toHaveValue("Kordrek Ironvein");
  await expect(notice(page)).toHaveCount(0);
  await page.getByLabel("Character name").fill("Valeros");
  await expect(page.locator(".char-switcher-trigger")).toContainText("Valeros");
}

test.describe("in Safari", () => {
  test.use({ userAgent: SAFARI });

  test("leaves a blank character alone", async ({ page }) => {
    await page.goto("/#/build");
    await page.getByLabel("Character name").fill("Valeros", { timeout: 20_000 });
    await expect(page.locator(".char-switcher-trigger")).toContainText("Valeros");
    await expect(notice(page)).toHaveCount(0);
  });

  test("shows for a character with a class, and stays gone once dismissed", async ({ page }) => {
    await makeCharacter(page);
    await expect(notice(page)).toContainText("only copy of Valeros");
    await notice(page).getByRole("button", { name: "Got it" }).click();
    await expect(notice(page)).toHaveCount(0);
    await reload(page);
    await expect(page.getByLabel("Character name")).toHaveValue("Valeros", { timeout: 20_000 });
    await expect(notice(page)).toHaveCount(0);
  });

  test("an export ends it, and Settings remembers the export", async ({ page }) => {
    await makeCharacter(page);
    const download = page.waitForEvent("download");
    await notice(page).getByRole("button", { name: "Export" }).click();
    expect((await download).suggestedFilename()).toBe("valeros.ledgermain.json");
    await expect(notice(page)).toHaveCount(0);

    await page.getByRole("tab", { name: "Settings" }).click();
    await expect(page.getByText(/^Last exported today/)).toBeVisible();
  });
});

test("other browsers get no notice, and Settings says nothing has been exported", async ({
  page,
}) => {
  await makeCharacter(page);
  await expect(notice(page)).toHaveCount(0);
  await page.getByRole("tab", { name: "Settings" }).click();
  await expect(page.getByText("Never exported from this browser.")).toBeVisible();
});
