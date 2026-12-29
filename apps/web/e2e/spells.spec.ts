import { expect, type Locator, type Page, test } from "@playwright/test";

import { reload } from "./reload.js";
import { typeSearch } from "./search.js";

/**
 * The spellbook editing flow in a real browser. Adding a spell means picking
 * from several hundred class spells, which happens in the full-screen spell
 * manager rather than in the builder panel — this drives that round trip:
 * open the manager, search, add, and confirm the pick lands in the panel's
 * known list after the dialog closes.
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
 * A spell row by name. Matches on `.pname` rather than the row's text: every
 * row embeds the spell's full description, so a bare `hasText` also matches
 * spells that merely *mention* the one you're after.
 */
function spellRow(scope: Locator, page: Page, name: string) {
  return scope
    .locator(".pick-row")
    .filter({ has: page.locator(".pname", { hasText: new RegExp(`^${name}$`) }) });
}

/** Build a wizard so the Spells panel has a caster class to work from. */
async function gotoWizardSpells(page: Page) {
  await page.goto("/");
  await expect(page.locator(".wordmark")).toContainText("Ledgermain");
  await page.getByRole("tab", { name: "Build" }).click();

  const classes = page.locator(".panel", { hasText: "Classes" }).first();
  await classes.getByRole("button", { name: "Wizard", exact: true }).click();

  // By heading, not by text: the Gear panel also mentions "Spellbooks (WIZ)".
  return page.locator(".panel").filter({
    has: page.getByRole("heading", { name: "Spellbook" }),
  });
}

test("a spell added in the manager lands in the panel's known list", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  const panel = await gotoWizardSpells(page);

  await panel.getByRole("button", { name: "Edit spellbook" }).click();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();

  await typeSearch(dialog.getByLabel("Search spells"), "mirror image");

  const browse = dialog.locator(".spell-pane").first();
  const knownPane = dialog.locator(".spell-pane--known");
  await expect(knownPane).toContainText("Nothing here yet");

  await spellRow(browse, page, "Mirror Image").getByRole("button", { name: "Add" }).click();

  // It appears in the known pane immediately, without the search being cleared.
  await expect(spellRow(knownPane, page, "Mirror Image")).toBeVisible();
  await expect(dialog.getByLabel("Search spells")).toHaveValue("mirror image");

  // Escape closes, and the panel behind reflects the new spell.
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(spellRow(panel, page, "Mirror Image")).toBeVisible();

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("spell levels collapse, and the state survives reopening", async ({ page }) => {
  // The only test that browses the class list unfiltered, so it holds the
  // suite's largest DOM — and a retry adds trace snapshots of it on top. The
  // default 30s budget left no room for that on a loaded CI runner.
  test.slow();
  const { consoleErrors, pageErrors } = guard(page);
  const panel = await gotoWizardSpells(page);
  await panel.getByRole("button", { name: "Edit spellbook" }).click();

  const dialog = page.getByRole("dialog");
  const browse = dialog.locator(".spell-pane").first();
  const level1 = browse.getByRole("button", { name: /^Level 1/ });

  await expect(spellRow(browse, page, "Alarm")).toBeVisible();
  await expect(level1).toHaveAttribute("aria-expanded", "true");

  await level1.click();
  await expect(level1).toHaveAttribute("aria-expanded", "false");
  await expect(spellRow(browse, page, "Alarm")).toHaveCount(0);
  // The heading keeps its count, so a collapsed level still shows it has spells.
  await expect(level1).toContainText("245");

  // Collapse is per pane: the known pane's own Level 2 is unaffected.
  await typeSearch(dialog.getByLabel("Search spells"), "mirror image");
  await spellRow(browse, page, "Mirror Image").getByRole("button", { name: "Add" }).click();
  const knownPane = dialog.locator(".spell-pane--known");
  await expect(knownPane.getByRole("button", { name: /^Level 2/ })).toHaveAttribute(
    "aria-expanded",
    "true",
  );

  // Reopening the manager restores the collapsed level.
  await page.keyboard.press("Escape");
  await panel.getByRole("button", { name: "Edit spellbook" }).click();
  await expect(browse.getByRole("button", { name: /^Level 1/ })).toHaveAttribute(
    "aria-expanded",
    "false",
  );

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

/**
 * Deep in a long class list the level heading is stuck to the top of the pane,
 * sitting over the rows rather than beside them. `.pick-row`'s
 * `content-visibility: auto` makes every row its own stacking context, so
 * without an explicit z-index the rows paint over the stuck heading and take
 * its clicks: the level stops collapsing, and the two texts overlap on screen.
 *
 * Asserted by hit-testing the heading rather than by `locator.click()`, which
 * scrolls its target into view first and in doing so un-sticks the heading —
 * clicking away the very condition under test.
 */
test("a level heading stuck to the top of a scrolled pane still collapses", async ({ page }) => {
  // Browses the class list unfiltered, so it holds the suite's largest DOM.
  test.slow();
  const { consoleErrors, pageErrors } = guard(page);
  const panel = await gotoWizardSpells(page);
  await panel.getByRole("button", { name: "Edit spellbook" }).click();

  const dialog = page.getByRole("dialog");
  const browse = dialog.locator(".spell-pane").first();
  const body = browse.locator(".spell-pane-body");
  const level1 = browse.getByRole("button", { name: /^Level 1/ });

  await expect(spellRow(browse, page, "Alarm")).toBeVisible();
  await body.evaluate((el) => el.scrollTo(0, 3000));
  await expect(level1).toHaveAttribute("aria-expanded", "true");

  // Over the heading's own label, the topmost element is the heading.
  const point = await level1.evaluate((head) => {
    const r = head.getBoundingClientRect();
    const x = r.left + 30;
    const y = r.top + r.height / 2;
    return { x, y, onTop: head.contains(document.elementFromPoint(x, y)) };
  });
  expect(point.onTop).toBe(true);

  await page.mouse.click(point.x, point.y);
  await expect(level1).toHaveAttribute("aria-expanded", "false");
  await expect(spellRow(browse, page, "Alarm")).toHaveCount(0);

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("a scrolled pane offers a way back to the top", async ({ page }) => {
  test.slow();
  const { consoleErrors, pageErrors } = guard(page);
  const panel = await gotoWizardSpells(page);
  await panel.getByRole("button", { name: "Edit spellbook" }).click();

  const dialog = page.getByRole("dialog");
  const browse = dialog.locator(".spell-pane").first();
  const body = browse.locator(".spell-pane-body");
  const toTop = browse.getByRole("button", { name: "Back to top of the spell list" });

  // Absent at the top of the list: nothing to rewind.
  await expect(spellRow(browse, page, "Alarm")).toBeVisible();
  await expect(toTop).toHaveCount(0);

  await body.evaluate((el) => el.scrollTo(0, 3000));
  await toTop.click();

  await expect.poll(() => body.evaluate((el) => el.scrollTop)).toBe(0);
  await expect(toTop).toHaveCount(0);

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("the school and level filters narrow the browse pane", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  const panel = await gotoWizardSpells(page);
  await panel.getByRole("button", { name: "Edit spellbook" }).click();

  const dialog = page.getByRole("dialog");
  const browse = dialog.locator(".spell-pane").first();

  await dialog.getByLabel("Filter by school").selectOption({ label: "Necromancy" });
  await dialog.getByLabel("Filter by spell level").selectOption({ label: "Level 1" });

  // Chill Touch is a level-1 wizard necromancy spell; Magic Missile (level 1,
  // evocation) must be filtered out by the school facet.
  await expect(spellRow(browse, page, "Chill Touch")).toBeVisible();
  await expect(spellRow(browse, page, "Magic Missile")).toHaveCount(0);

  // Clearing restores the unfiltered list.
  await dialog.getByRole("button", { name: "clear" }).click();
  await expect(spellRow(browse, page, "Magic Missile")).toHaveCount(1);

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

/**
 * The arcanist (a hybrid caster) splits her daily loop across two tabs:
 * Prepare (ready spells from the spellbook) and Cast (spend a slot on anything
 * readied). A fresh arcanist opens in Prepare; once a cantrip is readied it
 * shows in the Cast tab as an at-will spell (her spells-per-day table has no
 * level-0 column, so cantrips never spend a slot).
 */
test("an arcanist's prepared cantrips show as at-will in the Cast tab", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);

  await page.goto("/");
  await expect(page.locator(".wordmark")).toContainText("Ledgermain");
  await page.getByRole("tab", { name: "Build" }).click();
  await page
    .locator(".panel", { hasText: "Classes" })
    .first()
    .getByRole("button", { name: "Arcanist", exact: true })
    .click();

  await page.getByRole("tab", { name: "Play" }).click();
  const spells = page.locator(".panel").filter({
    has: page.getByRole("heading", { name: "Spells" }),
  });

  // Nothing readied yet, so the panel opens in Prepare mode.
  const prepare = spells.locator(".spell-mode-panel.is-prepare");
  await expect(prepare).toBeVisible();

  // Ready a cantrip: open the Cantrips level's picker and add Acid Splash.
  const prepareCantrips = prepare
    .locator("section.prep-level")
    .filter({ has: page.locator(".prep-head-label", { hasText: /^Cantrips$/ }) });
  await prepareCantrips.locator("details.prep-add > summary").click();
  await spells.getByRole("button", { name: "prepare Acid Splash" }).click();

  // Switch to the Cast tab: the readied cantrip shows there, at will.
  await spells.getByRole("tab", { name: "Cast" }).click();
  const castCantrips = spells
    .locator(".spell-mode-panel.is-cast section.prep-level")
    .filter({ has: page.locator(".prep-head-label", { hasText: /^Cantrips$/ }) });
  await expect(castCantrips.locator(".prep-name")).toHaveCount(0);
  await castCantrips.getByRole("button", { name: /^Cantrips/ }).click();
  await expect(castCantrips.locator(".prep-name", { hasText: "Acid Splash" })).toBeVisible();
  await expect(castCantrips.locator(".prep-atwill").first()).toHaveText("at will");

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

/**
 * An elemental specialist exercises the two mechanics that don't work like a
 * standard school's: the bonus school slot draws from the school's own
 * cross-school spell list rather than a `Spell.school` match, and the
 * opposition is a single element (Air's is fixed to Earth) instead of two
 * schools. Shocking Grasp is evocation, but it's on Air's 1st-level list.
 */
test("an air elementalist opposes Earth and fills the school slot from Air's list", async ({
  page,
}) => {
  const { consoleErrors, pageErrors } = guard(page);
  const panel = await gotoWizardSpells(page);

  const school = page.locator(".school-picker");
  await school.getByRole("combobox").selectOption({ label: "Air (Elemental)" });

  // Fixed opposite: chosen for the player, and no two-school picker in sight.
  const opposition = page.locator(".opposition-picker");
  await expect(opposition.getByRole("heading", { name: /Opposition Element/ })).toBeVisible();
  await expect(opposition.locator(".opposition-chosen")).toContainText("Earth");
  await expect(page.getByRole("heading", { name: "Opposition Schools" })).toHaveCount(0);

  // Learn Shocking Grasp — evocation, but on Air's list.
  await panel.getByRole("button", { name: "Edit spellbook" }).click();
  const dialog = page.getByRole("dialog");
  await typeSearch(dialog.getByLabel("Search spells"), "shocking grasp");
  await spellRow(dialog.locator(".spell-pane").first(), page, "Shocking Grasp")
    .getByRole("button", { name: "add" })
    .click();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await page.getByRole("tab", { name: "Play" }).click();
  const spells = page.locator(".panel").filter({
    has: page.getByRole("heading", { name: "Spells" }),
  });
  const schoolSlots = spells.locator(".school-slots");
  await expect(schoolSlots.locator(".school-slots-title")).toContainText("Air (Elemental)");

  const slotL1 = schoolSlots
    .locator("section.prep-level")
    .filter({ has: page.locator(".prep-head-label", { hasText: /^School L1$/ }) });
  await slotL1.locator("details.prep-add > summary").click();
  await slotL1.getByRole("button", { name: "prepare Shocking Grasp in the school slot" }).click();
  await expect(slotL1.locator(".prep-rows .prep-name")).toHaveText("Shocking Grasp");

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

/**
 * Kordrek, the bundled cleric: Divine Favor is ready, Resistance is a cantrip,
 * and Bless is already cast with its effect running.
 */
async function gotoKordrekSpells(page: Page) {
  const ac = page.locator(".seal", { hasText: "Armor Class" }).locator(".seal-value");
  await page.goto("/");
  // The sample is seeded after first paint; switch to it once the app is up.
  await expect(ac).toBeVisible({ timeout: 20_000 });
  await page.evaluate(() =>
    localStorage.setItem("pf1-tracker:activeCharacterId", "sample-kordrek-ironvein"),
  );
  await reload(page);
  // Kordrek is AC 19; the blank character that loads first is 10.
  await expect(ac).not.toHaveText("10", { timeout: 20_000 });
  await page.getByRole("tab", { name: "Play" }).click();
  const spells = page.locator(".panel").filter({
    has: page.getByRole("heading", { name: "Spells" }),
  });
  const rowFor = (name: string) =>
    spells
      .locator(".prep-row")
      .filter({ has: page.locator(".prep-name", { hasText: new RegExp(`^${name}$`) }) })
      .first();
  return { spells, rowFor };
}

test("a buff that spends a slot says Cast on self, and ending it never refunds the slot", async ({
  page,
}) => {
  const { consoleErrors, pageErrors } = guard(page);
  const { rowFor } = await gotoKordrekSpells(page);
  const row = rowFor("Divine Favor");

  // Spending a slot is spelled out on the button, apart from the plain Cast.
  const self = row.getByRole("button", { name: "Cast on self: Divine Favor" });
  await expect(self).toHaveText("Cast on self");
  await expect(row.getByRole("button", { name: "Cast Divine Favor" })).toBeVisible();
  await expect(row).not.toHaveClass(/is-expended/);

  // One tap: the slot is spent and the effect is on.
  // aria-disabled, not disabled: tapping explains why and does nothing else.
  await self.click({ force: true });
  await expect(row).toHaveClass(/is-expended/);
  await expect(row.getByRole("button", { name: "Recover Divine Favor" })).toBeVisible();
  const end = row.getByRole("button", { name: "End buff: Divine Favor" });
  await expect(end).toHaveText("End buff");

  // Ending the effect removes only the effect.
  await end.click();
  await expect(row).toHaveClass(/is-expended/);
  // The spell is already cast, so applying it again spends nothing more.
  const reapply = row.getByRole("button", { name: "Apply: Divine Favor" });
  await expect(reapply).toHaveText("Apply");
  await reapply.click();
  await expect(row.getByRole("button", { name: "End buff: Divine Favor" })).toBeVisible();
  await expect(row.getByRole("button", { name: "Recover Divine Favor" })).toHaveCount(1);

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("a plain Cast spends the slot without applying the buff", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  const { rowFor } = await gotoKordrekSpells(page);
  const row = rowFor("Divine Favor");

  await row.getByRole("button", { name: "Cast Divine Favor" }).click();
  await expect(row).toHaveClass(/is-expended/);
  await expect(row.getByRole("button", { name: "End buff: Divine Favor" })).toHaveCount(0);
  await expect(row.getByRole("button", { name: "Apply: Divine Favor" })).toBeVisible();

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("an at-will cantrip says Apply and an active buff says End buff", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  const { spells, rowFor } = await gotoKordrekSpells(page);

  // Cantrips sit behind one collapsed line until asked for.
  await spells.getByRole("button", { name: /^Cantrips/ }).click();
  const cantrip = rowFor("Resistance");
  const readyBefore = await spells.locator(".prep-count", { hasText: /ready/ }).first().innerText();
  const apply = cantrip.getByRole("button", { name: "Apply: Resistance" });
  await expect(apply).toHaveText("Apply");
  await expect(cantrip.getByRole("button", { name: /Cast on self/ })).toHaveCount(0);
  await apply.click();
  await expect(cantrip.getByRole("button", { name: "End buff: Resistance" })).toHaveText(
    "End buff",
  );
  // Nothing was spent: no slot count moved.
  await expect(spells.locator(".prep-count", { hasText: /ready/ }).first()).toHaveText(readyBefore);

  // Bless is already running and already cast: ending it is the only offer.
  const bless = rowFor("Bless");
  await expect(bless.getByRole("button", { name: "End buff: Bless" })).toBeVisible();
  await expect(bless.getByRole("button", { name: /Cast on self/ })).toHaveCount(0);

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("a spontaneous caster with no slots left can still see, but not use, Cast on self", async ({
  page,
}) => {
  const { consoleErrors, pageErrors } = guard(page);
  await page.goto("/");
  await expect(page.locator(".wordmark")).toContainText("Ledgermain");
  await page.getByRole("tab", { name: "Build" }).click();
  await page
    .locator(".panel", { hasText: "Classes" })
    .first()
    .getByRole("button", { name: "Sorcerer", exact: true })
    .click();
  const panel = page.locator(".panel").filter({
    has: page.getByRole("heading", { name: "Spells Known" }),
  });
  await panel.getByRole("button", { name: "Edit spellbook" }).click();
  const dialog = page.getByRole("dialog");
  await typeSearch(dialog.getByLabel("Search spells"), "mage armor");
  await spellRow(dialog.locator(".spell-pane").first(), page, "Mage Armor")
    .getByRole("button", { name: "Add" })
    .click();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await page.getByRole("tab", { name: "Play" }).click();
  const level1 = page
    .locator("section.prep-level")
    .filter({ has: page.locator(".prep-head-label", { hasText: /^Level 1$/ }) });
  const row = level1.locator(".prep-row").filter({ hasText: "Mage Armor" });
  const cast = row.getByRole("button", { name: "Cast Mage Armor" });
  const self = row.getByRole("button", { name: "Cast on self: Mage Armor" });

  // Spend every level-1 slot with plain casts.
  const remaining = level1.locator(".prep-count");
  for (let i = 0; i < 9 && !/^0\//.test((await remaining.innerText()).trim()); i++) {
    await cast.click();
  }
  await expect(remaining).toContainText(/^0\//);

  // Still labeled, so the player sees why: it is a cast, and none is left.
  await expect(self).toBeVisible();
  await expect(self).toHaveAttribute("aria-disabled", "true");
  // aria-disabled, not disabled: tapping explains why and does nothing else.
  await self.click({ force: true });
  await expect(row.getByRole("button", { name: "End buff: Mage Armor" })).toHaveCount(0);

  // Ready only keeps levels with a slot left, so the emptied level goes, and
  // showing everything brings it back.
  await page.getByRole("button", { name: "Ready only" }).click();
  await expect(level1).toHaveCount(0);
  await page.getByRole("button", { name: "Show everything" }).click();
  await expect(level1).toHaveCount(1);

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

/**
 * Kordrek keeps two Cure Light Wounds prepared, one already cast. The Cast
 * view reads them as one row, and Cast/Recover land on the right copy.
 */
test("identical prepared copies read as one row with a ready count", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  const { spells, rowFor } = await gotoKordrekSpells(page);
  const row = rowFor("Cure Light Wounds");
  const count = row.locator(".prep-ready-count");
  await expect(count).toHaveText(/1\/2 ready/);
  await expect(spells.locator(".prep-name", { hasText: /^Cure Light Wounds$/ })).toHaveCount(1);

  // The copies stay reachable: the spent one recovers on its own.
  await count.click();
  const copies = spells.getByRole("list", { name: "Cure Light Wounds copies" });
  await expect(copies.getByRole("listitem")).toHaveText([/Copy 1 · cast/, /Copy 2 · ready/]);

  // Group Cast takes the ready copy; the row then offers Recover for the group.
  await row.getByRole("button", { name: "Cast Cure Light Wounds" }).click();
  await expect(count).toHaveText(/0\/2 ready/);
  await expect(row).toHaveClass(/is-expended/);
  await expect(copies.getByRole("listitem")).toHaveText([/Copy 1 · cast/, /Copy 2 · cast/]);

  // Recover asks twice, and brings back exactly the copy it was pressed on.
  const second = copies.getByRole("button", { name: "Recover copy 2 of Cure Light Wounds" });
  await second.click();
  const confirm = copies.getByRole("button", {
    name: "Confirm recover copy 2 of Cure Light Wounds",
  });
  await expect(confirm).toHaveText("Confirm?");
  await confirm.click();
  await expect(copies.getByRole("listitem")).toHaveText([/Copy 1 · cast/, /Copy 2 · ready/]);
  await expect(count).toHaveText(/1\/2 ready/);

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("switching views, searching and filtering never spend or restore a slot", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  const { spells } = await gotoKordrekSpells(page);
  const headers = () => spells.locator(".prep-head").allInnerTexts();
  const before = await headers();
  expect(before.some((h) => /LEVEL 1\s+2\/4 ready/i.test(h))).toBe(true);

  await spells.getByRole("tab", { name: /^Prepare/ }).click();
  await expect(spells.locator(".spell-mode-panel.is-prepare")).toBeVisible();
  await spells.getByRole("tab", { name: "Cast" }).click();
  await spells.getByLabel("Search spells").fill("zzz");
  await expect(spells.getByText('No prepared spells match "zzz"')).toBeVisible();
  await spells.getByRole("button", { name: "Show everything" }).click();
  await spells.getByRole("button", { name: "Ready only" }).click();
  await spells.getByRole("button", { name: "Ready only" }).click();

  expect(await headers()).toEqual(before);

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("a name search narrows the levels and Ready only hides what is spent", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  const { spells, rowFor } = await gotoKordrekSpells(page);
  const names = spells.locator(".prep-row .prep-name");

  await spells.getByLabel("Search spells").fill("cure");
  await expect(names).toHaveText([
    "Cure Light Wounds",
    "Cure Moderate Wounds",
    "Cure Serious Wounds",
  ]);
  await spells.getByLabel("Search spells").fill("");

  // Bless and Bull's Strength are already cast; nothing else is.
  await expect(rowFor("Bless")).toBeVisible();
  await spells.getByRole("button", { name: "Ready only" }).click();
  await expect(rowFor("Bless")).toHaveCount(0);
  await expect(rowFor("Bull's Strength")).toHaveCount(0);
  await expect(rowFor("Divine Favor")).toBeVisible();
  // A group with a ready copy stays, spent copy and all.
  await expect(rowFor("Cure Light Wounds")).toContainText("1/2 ready");

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("an open slot in the Cast view leads to its picker in Prepare", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  const { spells } = await gotoKordrekSpells(page);

  await spells.getByRole("button", { name: "1 open" }).click();
  await expect(spells.getByRole("tab", { name: /^Prepare/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const level2 = spells
    .locator("section.prep-level")
    .filter({ has: page.locator(".prep-head-label", { hasText: /^Level 2$/ }) });
  await expect(level2.locator("details.prep-add")).toHaveJSProperty("open", true);
  // Level 1 is full, so its picker stays shut.
  const level1 = spells
    .locator("section.prep-level")
    .filter({ has: page.locator(".prep-head-label", { hasText: /^Level 1$/ }) });
  await expect(level1.locator("details.prep-add")).toHaveJSProperty("open", false);

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});
