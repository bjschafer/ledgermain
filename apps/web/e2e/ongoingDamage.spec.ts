import { expect, test, type Page } from "@playwright/test";

/**
 * Bleed end to end: typed into the damage box or set from the Conditions chip,
 * dealt by the round clock, undone from the toast, and stopped.
 */

async function gotoPlay(page: Page) {
  await page.goto("/");
  await expect(
    page.locator(".seal", { hasText: "Armor Class" }).locator(".seal-value"),
  ).toBeVisible({ timeout: 15_000 });
  await page.getByRole("tab", { name: "Play" }).click();
}

const currentHp = async (page: Page) =>
  Number.parseInt((await page.locator(".hp-big").first().textContent()) ?? "", 10);
const ongoing = (page: Page) => page.getByRole("list", { name: "Ongoing damage" });
const advance = (page: Page) => page.getByRole("button", { name: "Advance round" });

test("a typed bleed lands each round, can be undone, and stops", async ({ page }) => {
  await gotoPlay(page);
  const start = await currentHp(page);

  await page.getByLabel("Amount").fill("2 and 3 bleed");
  await page.getByRole("button", { name: "Damage", exact: true }).click();
  await expect.poll(() => currentHp(page)).toBe(start - 2);
  await expect(ongoing(page)).toContainText("3 bleed");

  await advance(page).click();
  await expect.poll(() => currentHp(page)).toBe(start - 5);
  await expect(page.locator(".toast-message")).toContainText("Took 3 bleed");

  // Undoing the round gives back the hit points and the round, not the bleed.
  await page.getByRole("button", { name: "Undo", exact: true }).first().click();
  await expect.poll(() => currentHp(page)).toBe(start - 2);
  await expect(page.locator(".round-now")).toHaveText("Round 1");
  await expect(ongoing(page)).toContainText("3 bleed");

  // Healing can't tell magic from rest, so it offers to stop the bleeding.
  await page.getByLabel("Amount").fill("1");
  await page.locator("#play-hp").getByRole("button", { name: "Heal", exact: true }).click();
  await page.getByRole("button", { name: "Stop bleeding" }).click();
  await expect(ongoing(page)).toHaveCount(0);
  await advance(page).click();
  await expect.poll(() => currentHp(page)).toBe(start - 1);
});

test("the Bleeding chip asks for an amount, and dice wait for the roll", async ({ page }) => {
  await gotoPlay(page);
  const start = await currentHp(page);
  const chip = page.getByRole("button", { name: "Bleeding", exact: true });

  await chip.click();
  await page.getByLabel("Bleed each round").fill("1d6");
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(chip).toHaveAttribute("aria-pressed", "true");

  await advance(page).click();
  await expect.poll(() => currentHp(page)).toBe(start);
  await page.getByLabel("1d6 bleed roll").fill("4");
  await page.getByRole("button", { name: "Take", exact: true }).click();
  await expect.poll(() => currentHp(page)).toBe(start - 4);
  await expect(page.getByLabel("1d6 bleed roll")).toHaveCount(0);

  await chip.click();
  await expect(ongoing(page)).toHaveCount(0);
});

test("on a phone the round chip's toast opens the owed roll", async ({ page }) => {
  await gotoPlay(page);
  await page.getByLabel("Amount").fill("1d4 fire per round");
  await page.getByRole("button", { name: "Damage", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });

  await page.getByRole("button", { name: /Advance to round/ }).click();
  await page.getByRole("button", { name: "Enter roll" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("1d4 fire roll").fill("2");
  await dialog.getByRole("button", { name: "Take", exact: true }).click();
  await expect(dialog.getByLabel("1d4 fire roll")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
