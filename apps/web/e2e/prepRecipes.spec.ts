import { expect, type Locator, type Page, test } from "@playwright/test";

import { reload } from "./reload.js";

/**
 * Preparation recipes (#246), end to end: save a wizard's loadout under a
 * name, re-apply it (mid-day only while nothing is spent, otherwise at New
 * day), read the stale-entry preview, and cancel without touching anything.
 * The planning arithmetic is pinned by unit tests (apps/web/test/
 * prepRecipes.test.ts); this drives the flows a player actually clicks.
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

/** Build a level-5 wizard with Fireball and Magic Missile in the spellbook. */
async function gotoWizardPrepare(page: Page) {
  await page.goto("/");
  await expect(page.locator(".wordmark")).toContainText("Ledgermain");
  await page.getByRole("tab", { name: "Build" }).click();

  const classes = page.locator(".panel", { hasText: "Classes" }).first();
  await classes.getByRole("button", { name: "Wizard", exact: true }).click();
  const stepper = classes.locator(".stepper").filter({ has: page.getByLabel("Wizard level") });
  for (let i = 0; i < 4; i++)
    await stepper.getByRole("button", { name: "Increase Wizard level" }).click();

  const panel = page.locator(".panel").filter({
    has: page.getByRole("heading", { name: "Spellbook" }),
  });
  await panel.getByRole("button", { name: "Edit spellbook" }).click();
  const dialog = page.getByRole("dialog");
  for (const name of ["Fireball", "Magic Missile"]) {
    await dialog.getByLabel("Search spells").fill(name);
    await dialog
      .locator(".spell-pane")
      .first()
      .locator(".pick-row")
      .filter({ has: page.locator(".pname", { hasText: new RegExp(`^${name}$`) }) })
      .getByRole("button", { name: "Add", exact: true })
      .click();
  }
  await dialog.getByLabel("Search spells").fill("");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await page.getByRole("tab", { name: "Play" }).click();
  const spells = page.locator(".panel").filter({
    has: page.getByRole("heading", { name: "Spells" }),
  });
  await spells.getByRole("tab", { name: /^Prepare/ }).click();
  return { page, spells };
}

/** One spell-level section of the panel, by its exact header label. */
function levelSection(page: Page, panel: Locator, label: string) {
  return panel
    .locator("section.prep-level")
    .filter({ has: page.locator(".prep-head-label", { hasText: new RegExp(`^${label}$`) }) });
}

async function prepareInto(page: Page, panel: Locator, level: string, name: string) {
  const section = levelSection(page, panel, level);
  const picker = section.locator("details.prep-add");
  if (!(await picker.evaluate((d) => (d as HTMLDetailsElement).open))) {
    await picker.locator(":scope > summary").click();
  }
  await section.getByRole("button", { name: `prepare ${name}`, exact: true }).click();
}

function recipesMenu(panel: Locator) {
  const root = panel.locator(".prep-recipes");
  return {
    open: async () => {
      const trigger = root.getByRole("button", { name: /Recipes/ });
      // The trigger toggles; only click it when the menu is shut.
      if ((await trigger.getAttribute("aria-expanded")) === "true") {
        await expect(root.locator(".prep-recipes-menu")).toBeVisible();
        return;
      }
      await trigger.click();
      await expect(root.locator(".prep-recipes-menu")).toBeVisible();
    },
    menu: root.locator(".prep-recipes-menu"),
  };
}

test("save a loadout, then re-apply it after clearing", async ({ page }) => {
  test.slow();
  const { consoleErrors, pageErrors } = guard(page);
  const { spells } = await gotoWizardPrepare(page);

  await prepareInto(page, spells, "Level 3", "Fireball");
  await prepareInto(page, spells, "Level 1", "Magic Missile");

  // Save under a name.
  const recipes = recipesMenu(spells);
  await recipes.open();
  await recipes.menu.getByRole("button", { name: "Save current as…" }).click();
  await recipes.menu.getByLabel(/Save current loadout as/).fill("Travel");
  await recipes.menu.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    spells.locator(".prep-recipes").getByRole("button", { name: /Recipes \(1\)/ }),
  ).toBeVisible();

  // Clear the loadout, then apply the recipe: the day comes back.
  await spells.getByRole("button", { name: "Re-prepare from scratch" }).click();
  await spells.getByRole("button", { name: "Clear all" }).click();
  await expect(spells.locator(".prep-row")).toHaveCount(0);

  await recipes.open();
  await recipes.menu.getByRole("button", { name: "Apply", exact: true }).click();
  // Preview: everything lands.
  await expect(recipes.menu).toContainText("everything lands");
  await recipes.menu.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(
    levelSection(page, spells, "Level 3").locator(".prep-rows .prep-name", { hasText: "Fireball" }),
  ).toBeVisible();
  await expect(
    levelSection(page, spells, "Level 1").locator(".prep-rows .prep-name", {
      hasText: "Magic Missile",
    }),
  ).toBeVisible();

  // The recipe survives a reload. Autosave is debounced 300ms; give the
  // last update time to reach IndexedDB first, or the reload resurrects
  // an older doc.
  await page.waitForTimeout(600);
  await reload(page);
  await page.getByRole("tab", { name: "Play" }).click();
  const spells2 = page.locator(".panel").filter({
    has: page.getByRole("heading", { name: "Spells" }),
  });
  // With spells prepared, the panel reopens in Cast; the recipes menu
  // lives in Prepare.
  await spells2.getByRole("tab", { name: /^Prepare/ }).click();
  const recipes2 = recipesMenu(spells2);
  await recipes2.open();
  await expect(recipes2.menu).toContainText("Travel");

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("a spent slot disables Apply: pick it at New day", async ({ page }) => {
  test.slow();
  const { consoleErrors, pageErrors } = guard(page);
  const { spells } = await gotoWizardPrepare(page);

  await prepareInto(page, spells, "Level 1", "Magic Missile");
  const recipes = recipesMenu(spells);
  await recipes.open();
  await recipes.menu.getByRole("button", { name: "Save current as…" }).click();
  await recipes.menu.getByLabel(/Save current loadout as/).fill("Travel");
  await recipes.menu.getByRole("button", { name: "Save", exact: true }).click();

  // Cast it: the slot is spent, so mid-day apply is refused with the reason.
  await spells.getByRole("tab", { name: "Cast" }).click();
  await levelSection(page, spells, "Level 1")
    .getByRole("button", { name: "Cast Magic Missile" })
    .click();
  await spells.getByRole("tab", { name: /^Prepare/ }).click();
  await recipes.open();
  const apply = recipes.menu.getByRole("button", { name: "Apply", exact: true }).first();
  await expect(apply).toBeDisabled();
  await expect(apply).toHaveAttribute("title", "Spent slots: pick it at New day");

  // New day with the recipe: one step restocks the loadout.
  await page.getByRole("button", { name: "New day" }).locator("..").getByText("▾").click();
  await page.getByLabel("Wizard").selectOption({ label: "Travel" });
  await page.getByRole("button", { name: "Start day" }).click();
  await spells.getByRole("tab", { name: /^Prepare/ }).click();
  await expect(
    levelSection(page, spells, "Level 1").locator(".prep-rows .prep-name", {
      hasText: "Magic Missile",
    }),
  ).toBeVisible();

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("a stale entry is explained in the preview, and Cancel changes nothing", async ({ page }) => {
  test.slow();
  const { consoleErrors, pageErrors } = guard(page);
  const { spells } = await gotoWizardPrepare(page);

  await prepareInto(page, spells, "Level 3", "Fireball");
  await prepareInto(page, spells, "Level 1", "Magic Missile");
  const recipes = recipesMenu(spells);
  await recipes.open();
  await recipes.menu.getByRole("button", { name: "Save current as…" }).click();
  await recipes.menu.getByLabel(/Save current loadout as/).fill("Dungeon");
  await recipes.menu.getByRole("button", { name: "Save", exact: true }).click();

  // Magic Missile leaves the spellbook: the recipe entry is now stale.
  await page.getByRole("tab", { name: "Build" }).click();
  const panel = page.locator(".panel").filter({
    has: page.getByRole("heading", { name: "Spellbook" }),
  });
  await panel.getByRole("button", { name: "Edit spellbook" }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .locator(".spell-pane--known")
    .locator(".pick-row")
    .filter({ has: page.locator(".pname", { hasText: "Magic Missile" }) })
    .getByRole("button", { name: "Remove", exact: true })
    .click();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await page.getByRole("tab", { name: "Play" }).click();
  await spells.getByRole("tab", { name: /^Prepare/ }).click();
  await recipes.open();
  await recipes.menu.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(recipes.menu).toContainText("1 entry can't be prepared");
  await expect(recipes.menu).toContainText("no longer in your spellbook");

  // Cancel leaves the loadout untouched.
  await recipes.menu.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(spells.locator(".prep-rows .prep-name", { hasText: "Fireball" })).toBeVisible();
  // Magic Missile left the spellbook, which prunes its prepared copies too;
  // cancel must not resurrect it: the loadout holds only Fireball.
  await expect(spells.locator(".prep-rows .prep-name", { hasText: "Magic Missile" })).toHaveCount(
    0,
  );

  // Applying keeps the valid entry and leaves the skipped slot empty.
  await recipes.open();
  await recipes.menu.getByRole("button", { name: "Apply", exact: true }).click();
  await recipes.menu.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(spells.locator(".prep-rows .prep-name", { hasText: "Fireball" })).toBeVisible();
  await expect(spells.locator(".prep-rows .prep-name", { hasText: "Magic Missile" })).toHaveCount(
    0,
  );

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});
