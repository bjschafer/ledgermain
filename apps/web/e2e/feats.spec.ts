import { expect, type Locator, type Page, test } from "@playwright/test";

import { reload } from "./reload.js";
import { typeSearch } from "./search.js";

/**
 * The feat picking flow in a real browser. Browsing the ~1500-feat catalog
 * happens in the full-screen feat manager rather than in the builder panel —
 * this drives that round trip: open the manager, search, add, and confirm the
 * pick lands in the panel's chosen list after the dialog closes.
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

/**
 * A feat row by name. Matches on `.pname` rather than the row's text: every row
 * embeds the feat's description and prereqs, so a bare `hasText` also matches
 * feats that merely *mention* the one you're after.
 */
function featRow(scope: Locator, page: Page, name: string) {
  return scope
    .locator(".pick-row")
    .filter({ has: page.locator(".pname", { hasText: new RegExp(`^${name}`) }) });
}

/** Build a fighter so the Feats panel has a feat budget to spend. */
async function gotoFighterFeats(page: Page) {
  await page.goto("/");
  await expect(page.locator(".wordmark")).toContainText("Ledgermain");
  await page.getByRole("tab", { name: "Build" }).click();

  const classes = page.locator(".panel", { hasText: "Classes" }).first();
  await classes.getByRole("button", { name: "Fighter", exact: true }).click();

  return page.locator(".panel").filter({
    has: page.getByRole("heading", { name: "Feats" }),
  });
}

test("a feat added in the manager lands in the panel's chosen list", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  const panel = await gotoFighterFeats(page);

  await panel.getByRole("button", { name: "Choose feats" }).click();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();

  const catalog = dialog.locator(".spell-pane").first();
  const taken = dialog.locator(".spell-pane--known");
  await expect(taken).toContainText("Nothing here yet");

  // Must be a feat with no structured prereqs: those hard-block the Add
  // button, and a fresh fighter (all 10s) fails Dodge's Dex 13. `.first()`
  // skips past "Toughness (Mythic)", which sorts after the base feat.
  await typeSearch(dialog.getByLabel("Search feats"), "Toughness");
  await featRow(catalog, page, "Toughness").first().getByRole("button", { name: /^Add / }).click();

  // It appears in the taken pane immediately, without clearing the search.
  await expect(featRow(taken, page, "Toughness")).toBeVisible();
  await expect(dialog.getByLabel("Search feats")).toHaveValue("Toughness");

  // Escape closes, and the panel behind reflects the new feat.
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(featRow(panel, page, "Toughness")).toBeVisible();

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("a gibberish search shows the empty-search affordance instead of nothing (#88)", async ({
  page,
}) => {
  const { consoleErrors, pageErrors } = guard(page);
  const panel = await gotoFighterFeats(page);
  await panel.getByRole("button", { name: "Choose feats" }).click();

  const dialog = page.getByRole("dialog");
  const catalog = dialog.locator(".spell-pane").first();

  await typeSearch(dialog.getByLabel("Search feats"), "Zzznotarealfeatxyz");
  const miss = catalog.locator(".search-miss");
  await expect(miss).toBeVisible();
  await expect(miss).toContainText("No matches for");
  await expect(miss).toContainText("Zzznotarealfeatxyz");
  // The homebrew-feat escape hatch is always shown; the "Report this gap"
  // button only appears when the feedback form is actually configured
  // (VITE_TURNSTILE_SITEKEY/VITE_API_URL), which local dev/e2e leaves unset.
  await expect(miss).toContainText("homebrew feat");

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("the category chips and hide-ineligible toggle narrow the catalog", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  const panel = await gotoFighterFeats(page);
  await panel.getByRole("button", { name: "Choose feats" }).click();

  const dialog = page.getByRole("dialog");
  const catalog = dialog.locator(".spell-pane").first();

  // Metamagic feats exist in the catalog but aren't Combat feats.
  await dialog.getByRole("button", { name: "Metamagic" }).click();
  await expect(featRow(catalog, page, "Empower Spell")).toBeVisible();
  await dialog.getByRole("button", { name: "Combat", exact: true }).click();
  await expect(featRow(catalog, page, "Empower Spell")).toHaveCount(0);

  // Power Attack needs Str 13, which a fresh fighter (all 10s) lacks, so it is
  // excluded too; Greater Weapon Focus stands in for any high-level feat.
  // The toggle names itself plainly and carries its state on aria-pressed;
  // a leading glyph would make the accessible name say which state is on.
  const hideIneligible = dialog.getByRole("button", { name: "Hide ineligible", exact: true });
  await expect(hideIneligible).toHaveAttribute("aria-pressed", "false");
  await hideIneligible.click();
  await expect(hideIneligible).toHaveAttribute("aria-pressed", "true");
  await expect(featRow(catalog, page, "Greater Weapon Focus")).toHaveCount(0);

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

/**
 * Kordrek, the bundled cleric, has Selective Channeling chosen: CHA 13 is
 * satisfied and "channel energy class feature" is prose the engine can't
 * verify.
 */
async function gotoKordrekFeats(page: Page) {
  const ac = page.locator(".seal", { hasText: "Armor Class" }).locator(".seal-value");
  await page.goto("/");
  await expect(ac).toBeVisible({ timeout: 20_000 });
  await page.evaluate(
    (id) => localStorage.setItem("pf1-tracker:activeCharacterId", id),
    "sample-kordrek-ironvein",
  );
  await reload(page);
  await expect(ac).not.toHaveText("10", { timeout: 20_000 });
  await page.getByRole("tab", { name: "Build" }).click();
  return page.locator(".panel").filter({ has: page.getByRole("heading", { name: "Feats" }) });
}

test("manual checks read as Check:, structured failures as ✗ (#251)", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  const panel = await gotoFighterFeats(page);
  await panel.getByRole("button", { name: "Choose feats" }).click();

  const dialog = page.getByRole("dialog");
  const catalog = dialog.locator(".spell-pane").first();
  const search = dialog.getByLabel("Search feats");

  // Prose only: a quiet manual check, never a warning, and the pick is open.
  await typeSearch(search, "Boon Companion");
  const boon = featRow(catalog, page, "Boon Companion").first();
  await expect(boon.locator(".ck-manual")).toHaveText(
    "Check: Animal companion class feature or familiar class feature.",
  );
  await expect(boon.locator(".ck-unmet")).toHaveCount(0);
  await expect(boon.getByRole("button", { name: "Add Boon Companion" })).toBeEnabled();

  // Failed ability: the ✗ line explains the requirement, so the matching
  // source prose is not repeated as a second manual line, and the pick locks.
  await typeSearch(search, "Power Attack");
  const powerAttack = featRow(catalog, page, "Power Attack").first();
  await expect(powerAttack.locator(".ck-unmet")).toHaveText("✗ STR 13");
  await expect(powerAttack.locator(".ck-met")).toHaveText("✓ BAB +1");
  await expect(powerAttack.locator(".ck-manual")).toHaveCount(0);
  await expect(powerAttack.getByRole("button", { name: /prerequisites not met/ })).toBeDisabled();

  // Hide ineligible excludes only the structured failure.
  await dialog.getByRole("button", { name: /Hide ineligible/ }).click();
  await expect(featRow(catalog, page, "Power Attack")).toHaveCount(0);
  await typeSearch(search, "Boon Companion");
  await expect(featRow(catalog, page, "Boon Companion")).toHaveCount(1);
  await dialog.getByRole("button", { name: /Hide ineligible/ }).click();

  // A satisfied OR group is one ✓ line next to the failed BAB; the prose for
  // both is fully covered by those checks, so no Check: line remains.
  await typeSearch(search, "Catch Off-Guard");
  await featRow(catalog, page, "Catch Off-Guard")
    .first()
    .getByRole("button", { name: "Add Catch Off-Guard" })
    .click();
  await typeSearch(search, "Improvised Weapon Mastery");
  const mastery = featRow(catalog, page, "Improvised Weapon Mastery").first();
  await expect(mastery.locator(".ck-met")).toHaveText("✓ Catch Off-Guard or Throw Anything");
  await expect(mastery.locator(".ck-unmet")).toHaveText("✗ BAB +8");
  await expect(mastery.locator(".ck-manual")).toHaveCount(0);
  await expect(mastery.getByRole("button", { name: /prerequisites not met/ })).toBeDisabled();

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("a chosen feat uses the same verdict wording as the catalog (#251)", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  const panel = await gotoKordrekFeats(page);

  const chosen = featRow(panel, page, "Selective Channeling").first();
  await expect(chosen.locator(".ck-met")).toHaveText("✓ CHA 13");
  await expect(chosen.locator(".ck-manual")).toHaveText("Check: channel energy class feature.");
  await expect(chosen.locator(".ck-unmet")).toHaveCount(0);

  await panel.getByRole("button", { name: "Choose feats" }).click();
  const dialog = page.getByRole("dialog");
  await typeSearch(dialog.getByLabel("Search feats"), "Selective Channeling");
  const catalogRow = featRow(
    dialog.locator(".spell-pane").first(),
    page,
    "Selective Channeling",
  ).first();
  const takenRow = featRow(
    dialog.locator(".spell-pane--known"),
    page,
    "Selective Channeling",
  ).first();
  await expect(catalogRow.locator(".ck-manual")).toHaveText("Check: channel energy class feature.");
  await expect(takenRow.locator(".ck-manual")).toHaveText("Check: channel energy class feature.");

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("verdict lines stay readable at 390px (#251)", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  await page.setViewportSize({ width: 390, height: 844 });
  const panel = await gotoFighterFeats(page);
  await panel.getByRole("button", { name: "Choose feats" }).click();

  const dialog = page.getByRole("dialog");
  const catalog = dialog.locator(".spell-pane").first();
  await typeSearch(dialog.getByLabel("Search feats"), "Improved Critical");
  const row = featRow(catalog, page, "Improved Critical").first();
  await expect(row.locator(".ck-unmet")).toHaveText("✗ BAB +8");
  await expect(row.locator(".ck-manual")).toHaveText("Check: Proficient with weapon.");
  await expect(row.locator(".ck-manual")).toBeVisible();
  // The verdicts wrap inside the row instead of widening it.
  expect(await row.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("a taken feat's dependents turn met and unmet with the pick (#276)", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  const panel = await gotoFighterFeats(page);

  // Power Attack needs STR 13; a fresh fighter starts at 10.
  const abilities = page.locator(".panel").filter({
    has: page.getByRole("heading", { name: "Ability Scores" }),
  });
  const str = abilities.getByRole("spinbutton", { name: "STR base score" });
  const raise = abilities.getByRole("button", { name: "Increase STR base score" });
  await raise.click();
  await raise.click();
  await raise.click();
  await expect(str).toHaveValue("13");

  await panel.getByRole("button", { name: "Choose feats" }).click();
  const dialog = page.getByRole("dialog");
  const catalog = dialog.locator(".spell-pane").first();
  const taken = dialog.locator(".spell-pane--known");
  const search = dialog.getByLabel("Search feats");

  await typeSearch(search, "Power Attack");
  await featRow(catalog, page, "Power Attack")
    .first()
    .getByRole("button", { name: "Add Power Attack" })
    .click();

  // Cleave's only missing prerequisite was Power Attack: its row turns ✓.
  await typeSearch(search, "Cleave");
  const cleave = featRow(catalog, page, "Cleave").first();
  await expect(cleave.locator(".ck-met", { hasText: "Power Attack" })).toBeVisible();
  await expect(cleave.locator(".ck-unmet")).toHaveCount(0);

  // The taken row's one-hop disclosure states the same verdict on its link.
  const powerAttack = featRow(taken, page, "Power Attack").first();
  await powerAttack.getByText(/^Leads to \(\d+\)$/).click();
  const cleaveDependent = powerAttack
    .locator(".feat-leads-to-item")
    .filter({ has: page.locator(".feat-leads-to-name", { hasText: /^Cleave$/ }) });
  await expect(cleaveDependent.locator(".feat-leads-to-status")).toHaveText("✓");

  // Removing the prerequisite turns the same row ✗ and locks Add again.
  await powerAttack.getByRole("button", { name: "Remove Power Attack" }).click();
  await expect(cleave.locator(".ck-unmet", { hasText: "Power Attack" })).toHaveText(
    "✗ Power Attack",
  );
  await expect(cleave.getByRole("button", { name: /prerequisites not met/ })).toBeDisabled();

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("Δ previews a feat's sheet changes; cancel is inert and Add matches the projection (#258)", async ({
  page,
}) => {
  const { consoleErrors, pageErrors } = guard(page);
  const panel = await gotoFighterFeats(page);
  await panel.getByRole("button", { name: "Choose feats" }).click();

  const dialog = page.getByRole("dialog");
  const catalog = dialog.locator(".spell-pane").first();
  const chosen = dialog.locator(".spell-pane--known");
  await typeSearch(dialog.getByLabel("Search feats"), "Toughness");

  const row = featRow(catalog, page, "Toughness").first();
  await row.getByRole("button", { name: "Preview adding Toughness" }).click();
  const preview = row.locator(".delta");
  await expect(preview).toBeVisible();
  await expect(preview).toContainText("with current buffs and conditions");
  await expect(preview).toContainText("HP max");
  await expect(preview).toContainText("10 → 13");

  // Collapsing is the inert cancel: nothing was added.
  await row.getByRole("button", { name: "Preview adding Toughness" }).click();
  await expect(row.locator(".delta")).toHaveCount(0);
  await expect(chosen).toContainText("Nothing here yet");

  // The commit performs the same change the preview projected.
  await row.getByRole("button", { name: "Preview adding Toughness" }).click();
  await row.getByRole("button", { name: "Add Toughness" }).click();
  const chosenRow = featRow(chosen, page, "Toughness");
  await expect(chosenRow).toBeVisible();

  // A taken feat's Δ projects the removal, which is the commit in reverse.
  await chosenRow.getByRole("button", { name: "Preview removing Toughness" }).click();
  await expect(chosenRow.locator(".delta")).toContainText("13 → 10");

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  const taken = featRow(panel, page, "Toughness");
  await expect(taken.locator(".delta")).toHaveCount(0);
  await taken.getByRole("button", { name: "Preview removing Toughness" }).click();
  await panel.getByRole("button", { name: "Choose feats" }).click();
  await page.keyboard.press("Escape");
  await expect(taken.locator(".delta")).toContainText("13 → 10");
  await expect(page.locator(".stat-hero-band .seal-foot")).toContainText("13 max");

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("the preview block wraps inside a 390px feat row (#258)", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  await page.setViewportSize({ width: 390, height: 844 });
  const panel = await gotoFighterFeats(page);
  await panel.getByRole("button", { name: "Choose feats" }).click();

  const dialog = page.getByRole("dialog");
  const catalog = dialog.locator(".spell-pane").first();
  await typeSearch(dialog.getByLabel("Search feats"), "Improved Initiative");
  const row = featRow(catalog, page, "Improved Initiative").first();
  await row.getByRole("button", { name: "Preview adding Improved Initiative" }).click();
  await expect(row.locator(".delta")).toContainText("Initiative");
  await expect(row.locator(".delta")).toContainText("+0 → +4");
  expect(await row.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});
