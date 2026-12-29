import { expect, type Locator, type Page, test } from "@playwright/test";

import { reload } from "./reload.js";
import { typeSearch } from "./search.js";

/**
 * The narrow-width Browse / Chosen switch in the full-screen pickers (#249):
 * at 390px the two side-by-side panes collapse into one full-height pane
 * behind a segmented tab pair. Both panes stay mounted (the inactive one is
 * merely hidden), so search text, filters, expanded rows and each pane's
 * scroll position survive a switch or a rotation, and the Chosen count
 * updates the moment a pick is added or removed.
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

const SAMPLE_ID = "sample-kordrek-ironvein";

/** Waits for the seeded store, then repoints the active character at the sample. */
async function gotoKordrekBuild(page: Page) {
  // The sample is seeded after first paint; switch to it once the app is up,
  // then reload and let it settle (the AC seal reads 10 on the blank sheet).
  const ac = page.locator(".seal", { hasText: "Armor Class" }).locator(".seal-value");
  await page.goto("/");
  await expect(ac).toBeVisible({ timeout: 20_000 });
  await page.evaluate((id) => localStorage.setItem("pf1-tracker:activeCharacterId", id), SAMPLE_ID);
  await reload(page);
  await expect(ac).not.toHaveText("10", { timeout: 20_000 });
  await page.getByRole("tab", { name: "Build" }).click();
}

/** At 390px the section rail is a "Sections" button; jump to a panel by name. */
async function jumpToSection(page: Page, label: string) {
  await page.getByRole("button", { name: /^Sections/ }).click();
  await page.locator(".section-index").getByRole("button", { name: label }).click();
  await expect(page.locator(".section-index")).toHaveCount(0);
}

function featRow(scope: Locator, page: Page, name: string) {
  return scope
    .locator(".pick-row")
    .filter({ has: page.locator(".pname", { hasText: new RegExp(`^${name}`) }) });
}

test("narrow feats: one pane behind Browse/Chosen tabs, state kept across switches (#249)", async ({
  page,
}) => {
  const { consoleErrors, pageErrors } = guard(page);
  await gotoKordrekBuild(page);
  await page.setViewportSize({ width: 390, height: 520 });
  await jumpToSection(page, "Feats");

  const panel = page
    .locator(".panel")
    .filter({ has: page.getByRole("heading", { name: "Feats" }) });
  await panel.getByRole("button", { name: "Choose feats" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();

  // Narrow: one visible pane, tab pair naming both, no side-by-side split.
  const tabs = dialog.locator(".pane-tab");
  await expect(tabs).toHaveCount(2);
  await expect(tabs.nth(1)).toHaveText(/Chosen \(3\)/);
  await expect(dialog.locator(".spell-pane--known")).toBeHidden();
  await expect(dialog.locator(".spell-pane").first()).toBeVisible();

  // Query + category chip survive a pane switch; the browse pane keeps its
  // scroll position because both panes stay mounted.
  const catalog = dialog.locator(".spell-pane").first();
  await typeSearch(dialog.getByLabel("Search feats"), "Power Attack");
  await expect(featRow(catalog, page, "Power Attack").first()).toBeVisible();
  // Clear the search so the pane has enough rows to scroll, then scroll it.
  await dialog.getByLabel("Search feats").fill("");
  const browseBody = catalog.locator(".spell-pane-body");
  await browseBody.evaluate((el) => {
    el.scrollTop = 120;
  });
  await tabs.nth(1).click();
  const chosenPanel = dialog.getByRole("tabpanel", { name: /Chosen/ });
  await expect(chosenPanel).toBeVisible();
  await expect(chosenPanel.getByText("Selective Channeling")).toBeVisible();
  await tabs.nth(0).click();
  // The pane kept both the query it was narrowed with and its scroll offset.
  await expect(dialog.getByLabel("Search feats")).toHaveValue("");
  await expect(browseBody.evaluate((el) => el.scrollTop)).resolves.toBeGreaterThan(0);

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("narrow feats: add and remove update both panes and the count at once (#249)", async ({
  page,
}) => {
  const { consoleErrors, pageErrors } = guard(page);
  await gotoKordrekBuild(page);
  await page.setViewportSize({ width: 390, height: 520 });
  await jumpToSection(page, "Feats");

  const panel = page
    .locator(".panel")
    .filter({ has: page.getByRole("heading", { name: "Feats" }) });
  await panel.getByRole("button", { name: "Choose feats" }).click();
  const dialog = page.getByRole("dialog");
  const tabs = dialog.locator(".pane-tab");
  const catalog = dialog.locator(".spell-pane").first();

  // A locked result is visible and disabled on the narrow surface too.
  // Kordrek (Str 14) qualifies for Power Attack; its Mythic namesake is locked.
  await typeSearch(dialog.getByLabel("Search feats"), "Power Attack");
  await expect(
    catalog.getByRole("button", { name: /Power Attack \(Mythic\): prerequisites not met/ }),
  ).toBeDisabled({ timeout: 10_000 });
  await featRow(catalog, page, "Power Attack")
    .first()
    .getByRole("button", { name: "Add Power Attack" })
    .click();
  await expect(tabs.nth(1)).toHaveText(/Chosen \(4\)/);

  // The chosen pane shows the pick; removing it drops the count and parks
  // focus on the pane rather than on <body> (the Remove button unmounted).
  await tabs.nth(1).click();
  const chosenPane = dialog.getByRole("tabpanel", { name: /Chosen/ });
  await featRow(chosenPane, page, "Power Attack")
    .first()
    .getByRole("button", { name: /^Remove/ })
    .click();
  await expect(tabs.nth(1)).toHaveText(/Chosen \(3\)/);
  await expect(chosenPane.locator(".pname", { hasText: /^Power Attack/ })).toHaveCount(0);

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("narrow feats: a parameter choice is editable and survives a rotation (#249)", async ({
  page,
}) => {
  const { consoleErrors, pageErrors } = guard(page);
  await gotoKordrekBuild(page);
  await page.setViewportSize({ width: 390, height: 520 });
  await jumpToSection(page, "Feats");

  const panel = page
    .locator(".panel")
    .filter({ has: page.getByRole("heading", { name: "Feats" }) });
  await panel.getByRole("button", { name: "Choose feats" }).click();
  const dialog = page.getByRole("dialog");
  const tabs = dialog.locator(".pane-tab");

  await tabs.nth(1).click();
  const chosenPane = dialog.getByRole("tabpanel", { name: /Chosen/ });
  const skillSelect = featRow(chosenPane, page, "Skill Focus").first().getByRole("combobox");
  await expect(skillSelect).toHaveValue("hea");
  await skillSelect.selectOption("acr");

  // Rotate to landscape (wide): panes go side by side and the edit sticks.
  await page.setViewportSize({ width: 844, height: 390 });
  const takenPane = dialog.locator(".spell-pane--known");
  await expect(takenPane).toBeVisible({ timeout: 10_000 });
  await expect(featRow(takenPane, page, "Skill Focus").first().getByRole("combobox")).toHaveValue(
    "acr",
  );

  // Rotate back: the tab pair returns with Chosen still active, and the choice
  // made before the rotation is intact.
  await page.setViewportSize({ width: 390, height: 520 });
  await expect(tabs).toHaveCount(2, { timeout: 10_000 });
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(featRow(chosenPane, page, "Skill Focus").first().getByRole("combobox")).toHaveValue(
    "acr",
  );

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("narrow feats: keyboard roving tabs, Escape, and focus return (#249)", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  await gotoKordrekBuild(page);
  await page.setViewportSize({ width: 390, height: 520 });
  await jumpToSection(page, "Feats");

  const panel = page
    .locator(".panel")
    .filter({ has: page.getByRole("heading", { name: "Feats" }) });
  const opener = panel.getByRole("button", { name: "Choose feats" });
  await opener.click();
  const dialog = page.getByRole("dialog");
  const tabs = dialog.locator(".pane-tab");

  await tabs.nth(0).focus();
  await page.keyboard.press("ArrowRight");
  await expect(tabs.nth(1)).toBeFocused();
  await expect(dialog.getByRole("tabpanel", { name: /Chosen/ })).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await expect(tabs.nth(0)).toBeFocused();
  await expect(dialog.getByRole("tabpanel", { name: "Browse" })).toBeVisible();

  // Escape closes, and focus lands back on the opener.
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();

  // The page behind was never scrollable while the dialog was open.
  await expect(page.evaluate(() => document.body.style.overflow)).resolves.not.toBe("hidden");

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("narrow traits: the same tab pattern with an empty chosen pane (#249)", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  await gotoKordrekBuild(page);
  await page.setViewportSize({ width: 390, height: 520 });
  await jumpToSection(page, "Traits");

  const panel = page.locator(".panel").filter({
    has: page.getByRole("heading", { name: "Traits" }),
  });
  await panel.getByRole("button", { name: "Choose traits" }).click();
  const dialog = page.getByRole("dialog");
  const tabs = dialog.locator(".pane-tab");

  await typeSearch(dialog.getByLabel("Search traits"), "careful");
  await dialog
    .locator(".spell-pane")
    .first()
    .locator(".pick-row")
    .filter({ hasText: "Careful Combatant" })
    .getByRole("button", { name: "Add", exact: true })
    .click();
  await expect(tabs.nth(1)).toHaveText(/Chosen \(1\)/);

  await tabs.nth(1).click();
  const chosenPane = dialog.getByRole("tabpanel", { name: /Chosen/ });
  await expect(chosenPane.locator(".pick-row")).toHaveCount(1);
  await chosenPane
    .getByRole("button", { name: /^Remove/ })
    .first()
    .click();
  await expect(chosenPane.locator(".empty")).toContainText("Nothing chosen yet");
  await expect(chosenPane.getByRole("button", { name: "Browse traits" })).toBeVisible();
  // The Browse button in the empty state switches panes without losing the search.
  await chosenPane.getByRole("button", { name: "Browse traits" }).click();
  await expect(dialog.getByLabel("Search traits")).toHaveValue("careful");

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("wide layouts keep the side-by-side panes (#249)", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  await gotoKordrekBuild(page);
  const panel = page
    .locator(".panel")
    .filter({ has: page.getByRole("heading", { name: "Feats" }) });
  await panel.getByRole("button", { name: "Choose feats" }).click();
  const dialog = page.getByRole("dialog");

  await expect(dialog.locator(".pane-tab")).toHaveCount(0);
  await expect(dialog.locator(".spell-pane--known")).toBeVisible();
  await expect(dialog.locator(".spell-pane").first()).toBeVisible();
  // Both panes share the row: the tab pair exists only on the narrow layout.
  const columns = await dialog
    .locator(".spell-manager-panes")
    .evaluate((el) => getComputedStyle(el).gridTemplateColumns);
  expect(columns.split(" ").length).toBe(2);

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});
