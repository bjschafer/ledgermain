import { expect, test, type Page } from "@playwright/test";

/**
 * Precision riders on a weapon line, end to end. The engine fixtures
 * (`packages/engine/test/precisionDamage.test.ts`) prove the dice against the
 * class tables; this checks the row a rogue at the table actually reads.
 */

const benign = (t: string) =>
  /fonts\.(googleapis|gstatic)|favicon|net::ERR_|Failed to load resource/i.test(t);

function guard(page: Page) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error" && !benign(msg.text())) consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => pageErrors.push(err.message));
  return { consoleErrors, pageErrors };
}

function panel(page: Page, name: string) {
  return page.locator(".panel").filter({ has: page.getByRole("heading", { name }) });
}

async function rogueWithDagger(page: Page, level: number) {
  await page.goto("/");
  const classes = panel(page, "Classes");
  await expect(classes).toBeVisible({ timeout: 15_000 });
  await classes.getByRole("button", { name: "Rogue", exact: true }).click();
  const value = classes.getByLabel("Rogue level", { exact: true });
  while (Number(await value.innerText()) < level) {
    await classes.locator(".stepper").getByRole("button", { name: "Increase Rogue level" }).click();
  }
  const weapons = panel(page, "Weapons");
  await weapons.scrollIntoViewIfNeeded();
  await weapons.getByRole("button", { name: "+ Add weapon" }).click();
  await weapons.getByPlaceholder("Search weapons…").fill("dagger");
  await weapons
    .locator(".pick-row", { hasText: "Dagger" })
    .first()
    .getByRole("button", { name: "Add" })
    .click();
}

test("a rogue 5's dagger line shows Sneak attack +3d6 with its trigger, tooltip and a copy button", async ({
  page,
}) => {
  const { consoleErrors, pageErrors } = guard(page);
  await rogueWithDagger(page, 5);

  const row = page.locator(".weapon-attack-row", { hasText: "Dagger" }).first();
  const precision = row.locator(".weapon-attack-precision");
  await expect(precision).toContainText("Precision");
  await expect(precision.locator(".precision-chip")).toHaveText("Sneak attack +3d6");
  await expect(precision.locator(".precision-trigger")).toHaveText("flanking or denied Dex");

  await precision.locator(".precision-chip").click();
  const tip = page.locator(".info-tip-bubble");
  await expect(tip).toContainText("not multiplied on a critical hit");
  await expect(tip).toContainText("Rogue 5: 3d6");

  const copy = precision.getByRole("button", { name: /Copy Dagger damage with sneak attack/ });
  await expect(copy).toHaveAttribute("title", /Copy 1d4 \+ \d+ \+ 3d6|Copy 1d4 \+ 3d6/);

  // The dice are never folded into the Dmg seal.
  await expect(row.locator(".seal", { hasText: "Dmg" })).not.toContainText("3d6");

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("a character with no precision source gets no Precision row", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  await page.goto("/");
  const classes = panel(page, "Classes");
  await expect(classes).toBeVisible({ timeout: 15_000 });
  await classes.getByRole("button", { name: "Fighter", exact: true }).click();
  const weapons = panel(page, "Weapons");
  await weapons.scrollIntoViewIfNeeded();
  await weapons.getByRole("button", { name: "+ Add weapon" }).click();
  await weapons.getByPlaceholder("Search weapons…").fill("dagger");
  await weapons
    .locator(".pick-row", { hasText: "Dagger" })
    .first()
    .getByRole("button", { name: "Add" })
    .click();

  await expect(page.locator(".weapon-attack-row", { hasText: "Dagger" }).first()).toBeVisible();
  await expect(page.locator(".weapon-attack-precision")).toHaveCount(0);

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});
