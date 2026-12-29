import { expect, type Page, test } from "@playwright/test";

import { reload } from "./reload.js";
import { typeSearch } from "./search.js";

/**
 * Gear editing in a real browser: every gear row is editable after creation,
 * including the charge cap. The motivating case is an imported wand recorded as
 * "47 charges" — really a standard 50-charge wand with 3 spent — which must be
 * correctable in place rather than deleted and re-added.
 */

const SAMPLE_ID = "sample-kordrek-ironvein";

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

const acValue = (page: Page) =>
  page.locator(".seal", { hasText: "Armor Class" }).locator(".seal-value");

/** Kordrek carries an active Bull's Strength, which is the suppression case. */
async function gotoSampleGear(page: Page) {
  await page.goto("/");
  await expect(acValue(page)).toBeVisible({ timeout: 20_000 });
  await page.evaluate((id) => localStorage.setItem("pf1-tracker:activeCharacterId", id), SAMPLE_ID);
  await reload(page);
  await expect(acValue(page)).not.toHaveText("10", { timeout: 20_000 });
  await page.getByRole("tab", { name: "Build" }).click();
  return page.locator(".panel", { hasText: "Gear & Inventory" });
}

async function gotoGear(page: Page) {
  await page.goto("/");
  await expect(page.locator(".wordmark")).toContainText("Ledgermain");
  await page.getByRole("tab", { name: "Build" }).click();
  return page.locator(".panel", { hasText: "Gear & Inventory" });
}

test("a wand's charge cap and spent charges are editable after creation", async ({ page }) => {
  const panel = await gotoGear(page);

  await panel.getByRole("button", { name: "Custom gear", exact: true }).click();
  await panel.getByLabel("Name").fill("Wand of Cure Light Wounds");
  await panel.getByRole("button", { name: "Add to gear" }).click();

  const row = panel.locator(".gear-row", { hasText: "Wand of Cure Light Wounds" });
  await expect(row).toBeVisible();

  await row.getByRole("button", { name: /^Edit/ }).click();
  await panel.getByLabel("Max charges").fill("50");
  await panel.getByLabel("Charges used", { exact: true }).fill("3");
  await panel.getByRole("button", { name: "Save changes" }).click();

  await expect(row.locator(".gear-charges")).toContainText("charges: 47/50");
});

test("adding a class kit expands it into the gear it packs", async ({ page }) => {
  const panel = await gotoGear(page);

  await panel.getByRole("button", { name: "Kit", exact: true }).click();
  await typeSearch(panel.getByPlaceholder("Search kits…"), "wizard");

  const pick = panel.locator(".pick-row", { hasText: "Kit, Wizard's" });
  // The picker previews the contents before you commit to adding them.
  await expect(pick).toContainText("13 items");
  await pick.getByRole("button", { name: "Add" }).click();

  // Packed gear lands as real rows, quantities intact.
  await expect(panel.locator(".gear-row", { hasText: "Bedroll" })).toBeVisible();
  await expect(panel.locator(".gear-row", { hasText: "Torch" })).toContainText("10");
  // A packed container stays a single row — no cutlery.
  await expect(panel.locator(".gear-row", { hasText: "Mess Kit" })).toBeVisible();
  await expect(panel.locator(".gear-row", { hasText: "Fork" })).toHaveCount(0);
  // The kit itself is never carried alongside its contents (double-counting).
  await expect(panel.locator(".gear-row", { hasText: "Kit, Wizard's" })).toHaveCount(0);
});

test("buying the same potion twice stacks the row and pays for both", async ({ page }) => {
  const panel = await gotoGear(page);

  await panel.getByLabel("gp (coins)", { exact: true }).fill("1000");

  await panel.getByRole("button", { name: "Potion / scroll / wand", exact: true }).click();
  const picker = panel.locator(".gear-picker");
  await picker.getByLabel("Pay from purse").check();
  await expect(picker.locator(".purse-note")).toContainText("carrying 1,000 gp");

  // A potion of cure moderate wounds is spell level 2 at CL 3: 2 x 3 x 50 gp.
  async function buyCureModerate() {
    await typeSearch(picker.getByPlaceholder("Search spells…"), "Cure Moderate Wounds");
    await picker
      .locator(".pick-row")
      .filter({ has: page.locator(".pname", { hasText: "Potion of Cure Moderate Wounds" }) })
      .first()
      .getByRole("button", { name: "Buy" })
      .click();
  }

  await buyCureModerate();
  const row = panel.locator(".gear-row", { hasText: "Potion of Cure Moderate Wounds" });
  await expect(row).toHaveCount(1);
  await expect(
    row.getByLabel("Potion of Cure Moderate Wounds quantity", { exact: true }),
  ).toHaveValue("1");
  await expect(panel.getByLabel("gp (coins)", { exact: true })).toHaveValue("700");

  await panel.getByRole("button", { name: "Potion / scroll / wand", exact: true }).click();
  await buyCureModerate();

  // The second one joins the first rather than opening its own row.
  await expect(row).toHaveCount(1);
  await expect(
    row.getByLabel("Potion of Cure Moderate Wounds quantity", { exact: true }),
  ).toHaveValue("2");
  await expect(panel.getByLabel("gp (coins)", { exact: true })).toHaveValue("400");
});

test("every add flow offers the same purchase, sharing one toggle", async ({ page }) => {
  const panel = await gotoGear(page);
  await panel.getByLabel("gp (coins)", { exact: true }).fill("500");

  // The toggle is ticked once, in the item picker.
  await panel.getByRole("button", { name: "Magic item", exact: true }).click();
  const items = panel.locator(".gear-picker");
  await items.getByLabel("Pay from purse").check();
  await typeSearch(items.getByPlaceholder("Search items…"), "Alchemist's Fire");
  const flask = items
    .locator(".pick-row")
    .filter({ has: page.locator(".pname", { hasText: "Alchemist's Fire" }) })
    .first();
  await expect(flask).toContainText("20 gp");
  await flask.getByRole("button", { name: "Buy" }).click();
  await expect(panel.getByLabel("gp (coins)", { exact: true })).toHaveValue("480");

  // ...and is still on in the armor picker, which prices the suit it is
  // configured to build: masterwork studded leather is 25 + 150 gp.
  await panel.getByRole("button", { name: "Armor / shield", exact: true }).click();
  const armor = panel.locator(".gear-picker");
  await expect(armor.getByLabel("Pay from purse")).toBeChecked();
  await armor.getByRole("button", { name: "Masterwork" }).click();
  await typeSearch(armor.getByPlaceholder("Search armor & shields…"), "Studded Leather");
  const suit = armor
    .locator(".pick-row")
    .filter({ has: page.locator(".pname", { hasText: "Masterwork Studded Leather" }) })
    .first();
  await expect(suit).toContainText("175 gp");
  await suit.getByRole("button", { name: "Buy" }).click();
  await expect(panel.getByLabel("gp (coins)", { exact: true })).toHaveValue("305");

  // A second flask joins the first rather than opening a second row.
  await panel.getByRole("button", { name: "Magic item", exact: true }).click();
  await typeSearch(
    panel.locator(".gear-picker").getByPlaceholder("Search items…"),
    "Alchemist's Fire",
  );
  await panel
    .locator(".gear-picker .pick-row")
    .filter({ has: page.locator(".pname", { hasText: "Alchemist's Fire" }) })
    .first()
    .getByRole("button", { name: "Buy" })
    .click();
  const flaskRow = panel.locator(".gear-row", { hasText: "Alchemist's Fire" });
  await expect(flaskRow).toHaveCount(1);
  await expect(flaskRow.getByLabel("Alchemist's Fire quantity", { exact: true })).toHaveValue("2");
  await expect(panel.getByLabel("gp (coins)", { exact: true })).toHaveValue("285");
});

test("a potion bought on Build is drunk from the Play tab", async ({ page }) => {
  const panel = await gotoGear(page);

  const name = "Potion of Cure Light Wounds";
  async function addPotion() {
    await panel.getByRole("button", { name: "Potion / scroll / wand", exact: true }).click();
    const picker = panel.locator(".gear-picker");
    await typeSearch(picker.getByPlaceholder("Search spells…"), "Cure Light Wounds");
    await picker
      .locator(".pick-row")
      .filter({ has: page.locator(".pname", { hasText: name }) })
      .first()
      .getByRole("button")
      .click();
  }
  await addPotion();
  await addPotion();
  await expect(panel.getByLabel(`${name} quantity`, { exact: true })).toHaveValue("2");

  await page.getByRole("tab", { name: "Play" }).click();
  const items = page.locator(".panel", { has: page.getByRole("heading", { name: "Items" }) });
  const row = items.locator(".res-row", { hasText: name });
  await expect(row.locator(".res-count")).toHaveText("2 left");

  await row.getByRole("button", { name: `use ${name}` }).click();
  await expect(row.locator(".res-count")).toHaveText("1 left");
  await expect(page.getByText(`Used ${name} (1 left)`)).toBeVisible();

  await page.getByRole("tab", { name: /^Build/ }).click();
  await expect(panel.getByLabel(`${name} quantity`, { exact: true })).toHaveValue("1");
});

test("Δ previews a gear item against live buffs; the commit matches the projection (#258)", async ({
  page,
}) => {
  const { consoleErrors, pageErrors } = guard(page);
  const panel = await gotoSampleGear(page);

  await panel.getByRole("button", { name: "Magic item", exact: true }).click();
  const picker = panel.locator(".gear-picker");
  await typeSearch(picker.getByPlaceholder("Search items…"), "Ring of Protection +1");
  const ring = picker.locator(".pick-row", { hasText: "Ring of Protection +1" }).first();
  await ring.getByRole("button", { name: "Preview adding Ring of Protection +1" }).click();
  const ringPreview = ring.locator(".delta");
  await expect(ringPreview).toContainText("with current buffs and conditions");
  await expect(ringPreview).toContainText("AC");
  await expect(ringPreview).toContainText("19 → 20");

  // Committing the previewed choice lands the projected AC.
  await ring.getByRole("button", { name: "Add", exact: true }).click();
  await expect(acValue(page)).toHaveText("20");
  await expect(panel.locator(".gear-row", { hasText: "Ring of Protection +1" })).toBeVisible();

  // The belt's +2 enhancement is beaten by the sample's active Bull's Strength.
  await panel.getByRole("button", { name: "Magic item", exact: true }).click();
  const picker2 = panel.locator(".gear-picker");
  await typeSearch(picker2.getByPlaceholder("Search items…"), "Belt of Giant Strength +2");
  const belt = picker2.locator(".pick-row", { hasText: "Belt of Giant Strength +2" }).first();
  await belt.getByRole("button", { name: "Preview adding Belt of Giant Strength +2" }).click();
  const beltPreview = belt.locator(".delta");
  await expect(beltPreview).toContainText("No change");
  await expect(beltPreview).toContainText("beaten by Bull's Strength (+4)");

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});
