import { expect, test, type Page } from "@playwright/test";

/**
 * Attacking for nonlethal damage, end to end. The engine fixtures
 * (`packages/engine/test/nonlethalAttacks.test.ts`) prove the numbers against
 * the printed rules; this adds that the switch on the Play attack line flips
 * the live state, the -4 shows up as a labelled component, and a catalog sap
 * arrives nonlethal.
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

/** The Weapons panel itself: a Fighter's weapon-training panel has "Weapons" in its heading too. */
const weaponsPanel = (page: Page) =>
  page.locator(".panel").filter({ has: page.getByRole("heading", { name: /^Weapons ix/ }) });

async function fighterWithWeapons(page: Page) {
  await page.goto("/");
  const classes = panel(page, "Classes");
  await expect(classes).toBeVisible({ timeout: 15_000 });
  await classes.getByRole("button", { name: "Fighter", exact: true }).click();

  const weapons = weaponsPanel(page);
  await weapons.scrollIntoViewIfNeeded();
  for (const [search, row] of [
    ["longsword", "Longsword"],
    ["sap", "Sap"],
  ] as const) {
    await weapons.getByRole("button", { name: "+ Add weapon" }).click();
    await weapons.getByPlaceholder("Search weapons…").fill(search);
    await weapons
      .locator(".pick-row")
      .filter({ has: page.locator(".pname", { hasText: new RegExp(`^${row}$`) }) })
      .getByRole("button", { name: "Add" })
      .click();
  }
}

const attackValue = (page: Page, weapon: string) =>
  page
    .locator(".weapon-attack-row", { hasText: weapon })
    .locator(".seal", { hasText: "Attack" })
    .locator(".seal-value");

test("flipping a longsword to nonlethal drops its attack by 4 and marks the damage", async ({
  page,
}) => {
  const { consoleErrors, pageErrors } = guard(page);
  await fighterWithWeapons(page);

  const row = page.locator(".weapon-attack-row", { hasText: "Longsword" });
  // Fighter 1: BAB +1, Str 10.
  await expect(attackValue(page, "Longsword")).toHaveText("+1");
  await expect(row).toContainText("-4 attack to deal nonlethal");

  const toggle = row.getByRole("button", { name: "Longsword nonlethal damage" });
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();

  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(attackValue(page, "Longsword")).toHaveText("-3");
  await expect(row.locator(".seal", { hasText: "Dmg" })).toContainText("nonlethal");
  await expect(row).toContainText("Nonlethal damage");

  // The penalty is a labelled component, not a silent number.
  await row.locator(".seal", { hasText: "Attack" }).click();
  await expect(row).toContainText("Longsword (nonlethal with a lethal weapon)");

  // And it flips back.
  await toggle.click();
  await expect(attackValue(page, "Longsword")).toHaveText("+1");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("a sap is nonlethal from the start with no penalty", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  await fighterWithWeapons(page);

  const row = page.locator(".weapon-attack-row", { hasText: "Sap" });
  await expect(attackValue(page, "Sap")).toHaveText("+1");
  await expect(row.getByRole("button", { name: "Sap nonlethal damage" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(row.locator(".seal", { hasText: "Dmg" })).toContainText("nonlethal");
  await expect(row).toContainText("-4 attack to deal lethal");

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});
