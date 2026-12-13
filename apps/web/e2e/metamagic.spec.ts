import { expect, type Locator, type Page, test } from "@playwright/test";

import { typeSearch } from "./search.js";

/**
 * Metamagic at the table, end to end. The slot arithmetic is pinned by unit
 * tests (`apps/web/test/metamagic.test.ts`); what this adds is the flow a
 * player actually clicks: the per-row Metamagic control appears only once a
 * metamagic feat is owned, a prepared caster's modified spell re-buckets into
 * the higher slot level, a spontaneous caster's cast-time toggle spends the
 * higher slot, and Magical Lineage's chosen spell casts cheaper again.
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
 * A spell-manager row by exact name (`.pname` rather than row text: rows embed
 * the full description, so a bare `hasText` also matches entries that merely
 * mention the one you're after).
 */
function pickRow(scope: Locator, page: Page, name: string) {
  return scope
    .locator(".pick-row")
    .filter({ has: page.locator(".pname", { hasText: new RegExp(`^${name}$`) }) });
}

/**
 * A feat-manager row by name PREFIX: a feat's `.pname` can carry trailing
 * markers (e.g. the wizard's "bonus slot" button), so an exact match misses.
 * Callers take `.first()` — the base feat sorts before its "-Like Ability" /
 * "(Mythic)" kin.
 */
function featRow(scope: Locator, page: Page, name: string) {
  return scope
    .locator(".pick-row")
    .filter({ has: page.locator(".pname", { hasText: new RegExp(`^${name}`) }) })
    .first();
}

/** Start a fresh character of the given class and return the Classes panel. */
async function pickClass(page: Page, className: string) {
  await page.goto("/");
  await expect(page.locator(".wordmark")).toContainText("Ledgermain");
  await page.getByRole("tab", { name: "Build" }).click();

  const classes = page.locator(".panel", { hasText: "Classes" }).first();
  await classes.getByRole("button", { name: className, exact: true }).click();
  return classes;
}

/**
 * Class levels render as a read-only stepper (no fillable input), so levelling
 * means clicking that row's own Increase button `times` times.
 */
async function levelUp(page: Page, scope: Locator, className: string, times: number) {
  const stepper = scope.locator(".stepper").filter({ has: page.getByLabel(`${className} level`) });
  for (let i = 0; i < times; i++) {
    await stepper.getByRole("button", { name: `Increase ${className} level` }).click();
  }
}

/** Add one feat through the feat manager (open, search, add, close). */
async function addFeat(page: Page, name: string) {
  const panel = page.locator(".panel").filter({
    has: page.getByRole("heading", { name: "Feats" }),
  });
  await panel.getByRole("button", { name: "Choose feats" }).click();

  const dialog = page.getByRole("dialog");
  await typeSearch(dialog.getByLabel("Search feats"), name);
  await featRow(dialog.locator(".spell-pane").first(), page, name)
    .getByRole("button", { name: /^Add / })
    .click();
  await expect(featRow(dialog.locator(".spell-pane--known"), page, name)).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
}

/** Add one spell to the known list through the spell manager (open, search, add, close). */
async function addKnownSpell(page: Page, panelHeading: string, name: string) {
  const panel = page.locator(".panel").filter({
    has: page.getByRole("heading", { name: panelHeading }),
  });
  await panel.getByRole("button", { name: "Edit spellbook" }).click();

  const dialog = page.getByRole("dialog");
  await typeSearch(dialog.getByLabel("Search spells"), name);
  await pickRow(dialog.locator(".spell-pane").first(), page, name)
    .getByRole("button", { name: "Add", exact: true })
    .click();
  await expect(pickRow(dialog.locator(".spell-pane--known"), page, name)).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
}

/** The Play tab's Spells panel. */
function spellsPanel(page: Page) {
  return page.locator(".panel").filter({
    has: page.getByRole("heading", { name: "Spells" }),
  });
}

/** One spell-level section of the panel, by its exact header label. */
function levelSection(panel: Locator, page: Page, label: string) {
  return panel
    .locator("section.prep-level")
    .filter({ has: page.locator(".prep-head-label", { hasText: new RegExp(`^${label}$`) }) });
}

/** A spell row in a level section, by exact spell name. */
function spellRow(section: Locator, page: Page, name: string) {
  return section
    .locator(".prep-row")
    .filter({ has: page.locator(".prep-name", { hasText: new RegExp(`^${name}$`) }) });
}

/**
 * Prepared caster: a level-5 wizard prepares Magic Missile plain, then takes
 * Empower Spell (+2) and Dazing Spell (+3). The Metamagic control is absent
 * until a metamagic feat is owned; once owned, applying Empower re-buckets the
 * prepared row from Level 1 to Level 3 (base+2), marks its base level, and
 * rewrites the damage chip; Dazing is offered but disabled because base 1 + 3
 * = 4 exceeds the wizard's highest slot (3).
 */
test("empowering a prepared spell re-buckets it two slot levels up", async ({ page }) => {
  // Two full manager round trips (spellbook + feats) plus four level-ups and
  // three mode switches — too many steps for the default budget on a loaded
  // CI runner once retry traces are added on top.
  test.slow();
  const { consoleErrors, pageErrors } = guard(page);

  const classes = await pickClass(page, "Wizard");
  await levelUp(page, classes, "Wizard", 4);
  await addKnownSpell(page, "Spellbook", "Magic Missile");

  // Prepare it into a level-1 slot.
  await page.getByRole("tab", { name: "Play" }).click();
  const spells = spellsPanel(page);
  const level1 = levelSection(spells, page, "Level 1");
  await level1.locator("details.prep-add > summary").click();
  await level1.getByRole("button", { name: "prepare Magic Missile", exact: true }).click();
  const row = spellRow(level1, page, "Magic Missile");
  await expect(row).toBeVisible();

  // Gating: no metamagic feat owned yet, so the row has no Metamagic control.
  await expect(row.locator(".prep-metamagic")).toHaveCount(0);

  await page.getByRole("tab", { name: "Build" }).click();
  await addFeat(page, "Empower Spell");
  await addFeat(page, "Dazing Spell");

  await page.getByRole("tab", { name: "Play" }).click();
  await spells.getByRole("tab", { name: "Prepare" }).click();
  await row.locator("details.prep-metamagic > summary").click();

  // Dazing Spell (a long-tail registry entry) is offered as an owned chip —
  // but disabled here: base 1 + 3 would need a level-4 slot and the wizard's
  // highest is 3.
  const dazing = row.getByRole("button", { name: "Dazing Spell +3" });
  await expect(dazing).toBeVisible();
  await expect(dazing).toBeDisabled();

  // Empower fits (1 + 2 = 3): the row leaves Level 1 and lands in Level 3,
  // consuming that level's single slot, with its base level called out.
  await row.getByRole("button", { name: "Empower Spell +2" }).click();
  const level3 = levelSection(spells, page, "Level 3");
  const movedRow = spellRow(level3, page, "Magic Missile");
  await expect(movedRow).toBeVisible();
  await expect(movedRow.locator(".prep-mm-badge")).toHaveText("base L1");
  await expect(level3.locator(".prep-count")).toContainText("1/1 prepared");
  await expect(spellRow(level1, page, "Magic Missile")).toHaveCount(0);

  // The point of applying the feat: the damage line carries Empower's half
  // again, alongside the three missiles a CL-5 caster fires.
  await expect(movedRow.locator(".spell-chip.is-damage")).toHaveText("1d4+1 +50% force ×3");

  // A second, plain copy: the Cast view lists the empowered one beneath it,
  // never merged into its count, and says which slot level it fills.
  const picker = level1.locator("details.prep-add");
  if (!(await picker.evaluate((d) => (d as HTMLDetailsElement).open))) {
    await picker.locator(":scope > summary").click();
  }
  await level1.getByRole("button", { name: "prepare Magic Missile", exact: true }).click();
  await spells.getByRole("tab", { name: "Cast" }).click();
  const castLevel1 = levelSection(spells, page, "Level 1");
  const plain = spellRow(castLevel1, page, "Magic Missile");
  await expect(plain).toHaveCount(1);
  await expect(plain.locator(".prep-ready-count")).toHaveCount(0);
  const variant = castLevel1.locator(".prep-variants .prep-row");
  await expect(variant.locator(".prep-name")).toHaveText("Empower Spell");
  await expect(variant).toContainText("L3 slot");
  await expect(levelSection(spells, page, "Level 3")).toContainText(
    "listed under Magic Missile in level 1",
  );

  // Cast takes the empowered copy's own slot and leaves the plain one ready.
  await variant.getByRole("button", { name: "Cast Magic Missile (Empower Spell)" }).click();
  await expect(variant).toHaveClass(/is-expended/);
  await expect(plain).not.toHaveClass(/is-expended/);
  await expect(levelSection(spells, page, "Level 3").locator(".prep-count")).toContainText(
    "0/1 ready",
  );

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

/**
 * Spontaneous caster: a level-4 sorcerer with Extend Spell toggles it at cast
 * time — the Cast button then spends a level-2 slot for the level-1 spell.
 * Magical Lineage is taken up front but names no spell yet (no pick, no
 * effect); once Mage Armor is chosen, the same toggle costs nothing and the
 * cast stays at level 1.
 */
test("extending a spontaneous cast spends the higher slot until Magical Lineage discounts it", async ({
  page,
}) => {
  // Three manager round trips (feats + spells known + traits) and repeated
  // mode switches — same time-budget reasoning as the wizard test above.
  test.slow();
  const { consoleErrors, pageErrors } = guard(page);

  const classes = await pickClass(page, "Sorcerer");
  await levelUp(page, classes, "Sorcerer", 3); // level 4: first level-2 slots
  await addFeat(page, "Extend Spell");
  await addKnownSpell(page, "Spells Known", "Mage Armor");

  // Take Magical Lineage, deliberately leaving its chosen spell unpicked.
  const traits = page.locator(".panel").filter({
    has: page.getByRole("heading", { name: "Traits" }),
  });
  await traits.getByRole("button", { name: "Choose traits" }).click();
  const dialog = page.getByRole("dialog");
  await typeSearch(dialog.getByRole("textbox", { name: "Search traits" }), "Magical Lineage");
  const traitHit = dialog.locator("section", { hasText: "Catalog" }).first().locator(".pick-row");
  await expect(traitHit.first()).toContainText("Magical Lineage");
  await traitHit.first().getByRole("button", { name: "Add" }).click();
  await expect(dialog.locator(".spell-pane--known .pick-row")).toContainText("Magical Lineage");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  // Cast time: Extend bumps the slot the Cast button spends to base+1.
  await page.getByRole("tab", { name: "Play" }).click();
  const spells = spellsPanel(page);
  const level1 = levelSection(spells, page, "Level 1");
  const level2 = levelSection(spells, page, "Level 2");
  await expect(level1.locator(".prep-count")).toContainText("6/6 remaining");
  await expect(level2.locator(".prep-count")).toContainText("3/3 remaining");

  const row = spellRow(level1, page, "Mage Armor");
  const cast = row.getByRole("button", { name: "Cast Mage Armor" });
  await expect(cast).toHaveAttribute("title", "Cast Mage Armor (spend 1 level-1 slot)");
  const castingTime = row.locator(".spell-strip .spell-chip").first();
  await expect(castingTime).toHaveText("Standard action");

  await row.locator("details.prep-metamagic > summary").click();
  await row.getByRole("button", { name: "Extend Spell +1" }).click();
  await expect(cast).toHaveAttribute(
    "title",
    "Cast Mage Armor with metamagic (spend 1 level-2 slot)",
  );
  // Metamagic added as a sorcerer casts makes a standard action a full-round one.
  await expect(castingTime).toHaveText("Full-round action");

  // Casting spends a level-2 slot and leaves the level-1 pool untouched.
  await cast.click();
  await expect(level2.locator(".prep-count")).toContainText("2/3 remaining");
  await expect(level1.locator(".prep-count")).toContainText("6/6 remaining");

  // Name Mage Armor as the Magical Lineage spell in the builder.
  await page.getByRole("tab", { name: "Build" }).click();
  await traits
    .locator(".pick-row")
    .filter({ hasText: "Magical Lineage" })
    .getByRole("combobox")
    .selectOption({ label: "Mage Armor (level 1)" });

  // The discount surfaces in the control, and the extended cast is back to a
  // level-1 slot (the +1 is fully absorbed, never below the base level).
  await page.getByRole("tab", { name: "Play" }).click();
  await row.locator("details.prep-metamagic > summary").click();
  await expect(row.locator(".prep-metamagic-discount")).toContainText(
    "Magical Lineage: metamagic on this spell costs 1 slot level less",
  );
  await row.getByRole("button", { name: "Extend Spell +1" }).click();
  await expect(cast).toHaveAttribute("title", "Cast Mage Armor (spend 1 level-1 slot)");

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

/**
 * Named-feat free metamagic, prepared side: a 6th-level magus who took the
 * Empowered Magic arcana can empower one spell a day at no change to its
 * slot, without owning Empower Spell. The chip is offered but locked until the
 * arcanum is armed; armed and applied, the row stays in its own level bucket
 * and the Cast button says what it will spend.
 */
test("a magus empowers one spell a day from the arcanum, not a higher slot", async ({ page }) => {
  // A spellbook round trip, five level-ups, an arcana pick and three mode
  // switches — same time-budget reasoning as the wizard test above.
  test.slow();
  const { consoleErrors, pageErrors } = guard(page);

  const classes = await pickClass(page, "Magus");
  await levelUp(page, classes, "Magus", 5); // level 6: Empowered Magic's own minimum
  await addKnownSpell(page, "Spellbook", "Shocking Grasp");

  const arcana = classes.locator(".magus-arcana-picker");
  await typeSearch(arcana.locator("input.search"), "Empowered Magic");
  await featRow(arcana, page, "Empowered Magic").getByRole("button", { name: "Add" }).click();

  await page.getByRole("tab", { name: "Play" }).click();
  const spells = spellsPanel(page);
  const level1 = levelSection(spells, page, "Level 1");
  await level1.locator("details.prep-add > summary").click();
  await level1.getByRole("button", { name: "prepare Shocking Grasp", exact: true }).click();

  const row = spellRow(level1, page, "Shocking Grasp");
  await row.locator("details.prep-metamagic > summary").click();

  // The magus does not have Empower Spell, so the chip is there but locked
  // until the arcanum is armed.
  const empower = row.getByRole("button", { name: "Empower Spell", exact: true });
  await expect(empower).toBeDisabled();

  await row.getByRole("button", { name: /^Free via Empowered Magic/ }).click();
  await expect(empower).toBeEnabled();
  await empower.click();

  // The empowered spell stays in its own level-1 bucket: no higher slot is
  // consumed, and the day's single use is what the Cast button spends.
  await expect(spellRow(level1, page, "Shocking Grasp")).toBeVisible();
  await expect(levelSection(spells, page, "Level 3")).toHaveCount(0);

  // Casting is the Cast tab's job; the free application armed here still applies.
  await spells.getByRole("tab", { name: "Cast" }).click();
  const castRow = spellRow(levelSection(spells, page, "Level 1"), page, "Shocking Grasp");
  await expect(castRow.getByRole("button", { name: "Cast Shocking Grasp" })).toHaveAttribute(
    "title",
    "Cast Shocking Grasp with metamagic via Empowered Magic (spend 1 use)",
  );
  await expect(castRow.locator(".spell-chip.is-damage")).toContainText("+50%");

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

/**
 * Theologian Domain Secret: a 5th-level cleric names one domain spell and one
 * of the nine feats the ability offers, and that spell prepares already
 * modified, in its own slot level rather than a higher one.
 */
test("a theologian's domain secret prepares its spell already extended", async ({ page }) => {
  test.slow();
  const { consoleErrors, pageErrors } = guard(page);

  const classes = await pickClass(page, "Cleric");
  await levelUp(page, classes, "Cleric", 4); // level 5: Domain Secret

  const archetypes = classes.locator(".subsection").filter({
    has: page.getByRole("heading", { name: "Archetypes" }),
  });
  await archetypes.getByRole("button", { name: "+ Add an archetype" }).click();
  await typeSearch(archetypes.locator("input.search"), "Theologian");
  await archetypes
    .getByRole("button", { name: /^Theologian/ })
    .first()
    .click();

  // One domain, then the secret: Air's 1st-level spell is Obscuring Mist.
  const domains = classes.locator(".subsection").filter({
    has: page.getByRole("heading", { name: "Domains" }),
  });
  await domains.getByRole("button", { name: "Air", exact: true }).first().click();

  const secret = classes.locator(".subsection").filter({
    has: page.getByRole("heading", { name: "Domain Secret" }),
  });
  const row1 = secret.locator(".pick-row").first();
  await row1.getByRole("combobox").first().selectOption({ label: "Obscuring Mist (level 1)" });
  await row1.getByRole("combobox").nth(1).selectOption({ label: "Extend Spell" });

  // Prepared into its domain slot, it arrives with Extend already on and
  // still occupies a level-1 slot.
  await page.getByRole("tab", { name: "Play" }).click();
  const spells = spellsPanel(page);
  const level1 = levelSection(spells, page, "Level 1");
  await level1.locator("details.prep-add > summary").click();
  await level1.getByRole("button", { name: "prepare Obscuring Mist", exact: true }).click();

  const row = spellRow(level1, page, "Obscuring Mist");
  await expect(row).toBeVisible();
  await expect(levelSection(spells, page, "Level 2")).not.toContainText("Obscuring Mist");
  await row.locator("details.prep-metamagic > summary").click();
  await expect(row.locator("details.prep-metamagic > summary")).toHaveText("Metamagic (1)");
  await expect(row.getByRole("button", { name: "Extend Spell", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});
