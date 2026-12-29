import { expect, type Page, test } from "@playwright/test";

import { reload } from "./reload.js";
import { typeSearch } from "./search.js";

/**
 * Named equipment sets end to end: save two setups in Build, switch between
 * them in Play, and take the switch back with one Undo. The sample character
 * (chainmail + heavy steel shield + heavy mace) gives the swap a real AC and
 * attack-line difference.
 */

const SAMPLE_ID = "sample-kordrek-ironvein";
const ACTIVE_ID_KEY = "pf1-tracker:activeCharacterId";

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

const sealValue = (page: Page) =>
  page.locator(".seal", { hasText: "Armor Class" }).locator(".seal-value");

/** Wait for the initial character selection before switching the active sample. */
async function gotoSample(page: Page, width: number) {
  await page.goto("/");
  const build = page.getByRole("tab", { name: /^Build/ });
  await expect(build).toHaveAttribute("aria-selected", "true", { timeout: 20_000 });
  await expect(async () => {
    await page.evaluate(([key, id]: readonly [string, string]) => localStorage.setItem(key, id), [
      ACTIVE_ID_KEY,
      SAMPLE_ID,
    ] as const);
    await reload(page);
    await expect(
      page.getByRole("banner").getByRole("button", { name: "Kordrek Ironvein" }),
    ).toBeVisible({
      timeout: 5_000,
    });
  }).toPass({ timeout: 25_000 });
  await build.click();
  await page.setViewportSize({ width, height: 844 });
}

/** The AC readout the current viewport actually shows. */
function acValue(page: Page, width: number) {
  return width < 940
    ? page.locator(".stat-strip-item", { hasText: "AC" }).first().locator(".stat-strip-value")
    : sealValue(page);
}

async function openSets(page: Page) {
  const panel = page.locator(".panel", { hasText: "Gear & Inventory" });
  await panel.getByRole("button", { name: /^Sets/ }).click();
  return panel.locator('[aria-label="Equipment sets"]');
}

async function saveSet(page: Page, name: string) {
  const menu = await openSets(page);
  await menu.getByRole("button", { name: "Save current as…" }).click();
  await menu.getByLabel("Save current equipment as").fill(name);
  await menu.getByLabel("Save current equipment as").press("Enter");
  await expect(menu.locator(".prep-recipes-row-name", { hasText: name })).toBeVisible();
  return menu;
}

async function toggleGear(page: Page, name: string) {
  const panel = page.locator(".panel", { hasText: "Gear & Inventory" });
  await panel.locator(".gear-row", { hasText: name }).locator('input[type="checkbox"]').uncheck();
}

for (const width of [390, 1280]) {
  test(`${width}px: save two sets in Build, switch in Play, undo the switch`, async ({ page }) => {
    const { consoleErrors, pageErrors } = guard(page);
    await gotoSample(page, width);

    // Before any set exists, Play has no Equipment panel at all.
    await page.getByRole("tab", { name: "Play" }).click();
    await expect(page.locator("#play-equipment")).toHaveCount(0);
    await page.getByRole("tab", { name: "Build" }).click();

    // Armoured: everything as carried.
    await saveSet(page, "Armoured");
    // Travelling: armour and shield off, mace stowed.
    await toggleGear(page, "Chainmail");
    await toggleGear(page, "Heavy Steel Shield");
    const weapons = page.locator(".panel", { hasText: "Weapons" });
    await weapons.getByLabel("Heavy Mace readied").uncheck();
    const menu = await saveSet(page, "Travelling");
    await expect(menu.getByText("4 items").first()).toBeVisible();
    // Inspect shows the saved state, and that the mace is now stowed.
    await menu
      .locator(".prep-recipes-row", { hasText: "Travelling" })
      .getByRole("button", {
        name: "Inspect",
      })
      .click();
    await expect(
      menu
        .locator(".prep-recipes-row", { hasText: "Travelling" })
        .locator(".equip-set-inspect-row", {
          hasText: "Heavy Mace",
        }),
    ).toContainText("stowed");
    await page.keyboard.press("Escape");

    await page.getByRole("tab", { name: "Play" }).click();
    const ac = acValue(page, width);
    // Build left the character in the Travelling state: no armour, no shield.
    await expect(ac).toHaveText("11");

    // The rail lists the new section next to Hit Points.
    await expect(page.locator("#play-equipment")).toHaveAttribute("data-nav-label", "Equipment");
    const equipment = page.locator("#play-equipment");
    await equipment.getByRole("button", { name: /^Armoured/ }).click();
    await equipment.getByRole("button", { name: "Apply" }).click();
    await expect(ac).toHaveText("19");
    await expect(page.locator(".session-log-row")).toHaveCount(1);

    // Two taps: the preview names every flag it would flip.
    await equipment.getByRole("button", { name: /^Travelling/ }).click();
    // Two taps: the preview names every flag it would flip.
    await expect(equipment.locator(".equip-set-change", { hasText: "Chainmail" })).toContainText(
      "off",
    );
    await expect(
      equipment.locator(".equip-set-change", { hasText: "Heavy Steel Shield" }),
    ).toContainText("off");
    await expect(equipment.locator(".equip-set-change", { hasText: "Heavy Mace" })).toContainText(
      "stowed",
    );
    await expect(equipment.locator(".delta-label", { hasText: "AC" }).first()).toBeVisible();

    await equipment.getByRole("button", { name: "Apply" }).click();
    await expect(ac).toHaveText("11");

    // One line per switch, and the stowed weapon leaves the sheet's attack list.
    await expect(page.locator(".session-log-row")).toHaveCount(2);
    await expect(page.locator(".session-log-text").first()).toContainText(
      'Switched to "Travelling"',
    );
    if (width < 940) {
      await page.getByRole("button", { name: "Open character sheet" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
    }
    const sheet = width < 940 ? page.getByRole("dialog") : page.locator(".sheet-col");
    await expect(sheet.locator(".weapon-attack-row", { hasText: "Heavy Mace" })).toHaveCount(0);
    if (width < 940) await page.getByRole("dialog").getByRole("button", { name: /close/i }).click();

    // One Undo restores the whole switch, attacks included.
    await page
      .locator(".panel", { hasText: "Session Log" })
      .getByRole("button", { name: "Undo" })
      .click();
    await expect(ac).toHaveText("19");
    await expect(page.locator(".session-log-row")).toHaveCount(1);
    if (width < 940) {
      await page.getByRole("button", { name: "Open character sheet" }).click();
    }
    await expect(
      (width < 940 ? page.getByRole("dialog") : page.locator(".sheet-col")).locator(
        ".weapon-attack-row",
        { hasText: "Heavy Mace" },
      ),
    ).toHaveCount(1);
    if (width < 940) await page.getByRole("dialog").getByRole("button", { name: /close/i }).click();

    // Sets live on the document: a reload keeps them, and switching to another
    // character swaps them out (and back in). The undo writes through the
    // debounced autosave, so let it land before reloading.
    await page.waitForTimeout(600);
    await reload(page);
    await expect(ac).toHaveText("19");
    await expect(page.locator("#play-equipment")).toBeVisible();
    await page.getByRole("button", { name: "Kordrek Ironvein" }).click();
    await page.getByRole("option", { name: "New Adventurer" }).click();
    await page.getByRole("tab", { name: "Play" }).click();
    await expect(page.locator("#play-equipment")).toHaveCount(0);
    await page.getByRole("button", { name: "New Adventurer" }).click();
    await page.getByRole("option", { name: /Kordrek Ironvein/ }).click();
    await expect(page.locator("#play-equipment")).toBeVisible();
    await expect(ac).toHaveText("19");

    expect(pageErrors, pageErrors.join("\n")).toEqual([]);
    expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
  });
}

test("1280px: set switches keep HP atomic, the Sets menu stays in the panel, and a stale edit keeps its id", async ({
  page,
}) => {
  const { consoleErrors, pageErrors } = guard(page);
  await gotoSample(page, 1280);
  const gear = page.locator(".panel", { hasText: "Gear & Inventory" });
  const weapons = page.locator(".panel", { hasText: "Weapons" });
  const hp = page.locator(".hp-big");

  // Open the weapon edit BEFORE any set exists, so its draft predates the
  // instanceId the first save stamps on.
  await weapons
    .locator(".gear-row", { hasText: "Heavy Mace" })
    .getByRole("button", { name: "Edit" })
    .click();
  await saveSet(page, "Edit guard");
  await weapons.getByRole("button", { name: "Save changes" }).click();

  // The saved set still names the mace: the stale draft did not drop its id.
  await openSets(page);
  const editGuard = gear.locator(".prep-recipes-row", { hasText: "Edit guard" });
  await expect(editGuard.locator(".prep-recipes-row-count")).toContainText("4 items");
  await expect(editGuard.locator(".prep-recipes-row-count")).not.toContainText("missing");
  await page.keyboard.press("Escape");

  // Both Escape and clicking outside must disarm Delete.
  for (const dismiss of [
    () => page.keyboard.press("Escape"),
    () => gear.getByText("Wealth", { exact: true }).click(),
  ]) {
    await openSets(page);
    await editGuard.getByRole("button", { name: "Delete" }).click();
    await dismiss();
    await expect(editGuard).toHaveCount(0);
    await openSets(page);
    await editGuard.getByRole("button", { name: "Delete" }).click();
    await expect(editGuard.getByRole("button", { name: "Keep" })).toBeVisible();
    await page.keyboard.press("Escape");
  }

  // Collapsed, the header still offers Sets, and the open menu hangs over the
  // page rather than being clipped by the panel: its bottom edge takes clicks.
  await gear.locator(".panel-caret-btn").click();
  await gear.getByRole("button", { name: /^Sets/ }).click();
  const menuEl = gear.locator('[aria-label="Equipment sets"]');
  await expect(menuEl).toBeVisible();
  const menuBox = await menuEl.boundingBox();
  expect(menuBox).not.toBeNull();
  const bottomHit = await page.evaluate(
    ({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[aria-label="Equipment sets"]'),
    { x: menuBox!.x + menuBox!.width / 2, y: menuBox!.y + menuBox!.height - 4 },
  );
  expect(bottomHit).toBe(true);
  expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(1280);
  await page.keyboard.press("Escape");
  await gear.locator(".panel-caret-btn").click();

  // Start at full HP with the belt equipped so removing it must clamp.
  await page.getByRole("tab", { name: "Play" }).click();
  await page.locator(".hp-controls").getByLabel("Amount").fill("100");
  await page.locator(".hp-controls").getByRole("button", { name: "Heal" }).click();
  await expect(hp).toHaveText("48/48");

  await page.getByRole("tab", { name: "Build" }).click();
  await gear.getByRole("button", { name: "Magic item", exact: true }).click();
  const picker = gear.locator(".gear-picker");
  await typeSearch(picker.getByPlaceholder("Search items…"), "Belt of Mighty Constitution");
  await picker
    .locator(".pick-row")
    .filter({ has: page.locator(".pname", { hasText: "Belt of Mighty Constitution +2" }) })
    .first()
    .getByRole("button", { name: "Add", exact: true })
    .click();
  const beltRow = gear.locator(".gear-row", { hasText: "Belt of Mighty Constitution +2" });
  await expect(beltRow).toBeVisible();
  await beltRow.locator(".gear-equip input").uncheck();
  await saveSet(page, "No belt");
  await beltRow.locator(".gear-equip input").check();
  await saveSet(page, "Belt on");

  // A set whose only difference is a sold item previews it but cannot Apply.
  await gear.getByRole("button", { name: "Custom gear", exact: true }).click();
  await gear.getByLabel("Name").fill("Torch");
  await gear.getByRole("button", { name: "Add to gear" }).click();
  await saveSet(page, "With torch");
  await gear
    .locator(".gear-row", { hasText: "Torch" })
    .getByRole("button", { name: "Remove" })
    .click();
  await page.keyboard.press("Escape");

  await page.getByRole("tab", { name: "Play" }).click();
  await expect(hp).toHaveText("53/53");
  const equipment = page.locator("#play-equipment");
  await equipment.getByRole("button", { name: /^With torch/ }).click();
  await expect(equipment.locator(".equip-set-change.is-skip", { hasText: "Torch" })).toContainText(
    "sold or removed",
  );
  await expect(equipment.getByRole("button", { name: "Apply" })).toBeDisabled();
  await equipment.getByRole("button", { name: /^With torch/ }).click();

  const logRows = page.locator(".session-log-row");
  const loggedBefore = await logRows.count();

  // A set switch never heals: the lowered max clamps current in the same
  // document, and the preview says so.
  await equipment.getByRole("button", { name: /^No belt/ }).click();
  await expect(equipment.locator(".equip-set-hp")).toContainText(
    "Max HP falls to 48; current HP drops 53 → 48.",
  );
  await equipment.getByRole("button", { name: "Apply" }).click();
  await expect(hp).toHaveText("48/48");
  await expect(logRows).toHaveCount(loggedBefore + 1);

  // A raised max leaves current HP alone, even at full health: 48/48 becomes
  // 48/53, not 53/53.
  await equipment.getByRole("button", { name: /^Belt on/ }).click();
  await expect(equipment.locator(".equip-set-hp")).toContainText(
    "Max HP rises to 53; current HP stays 48.",
  );
  await equipment.getByRole("button", { name: "Apply" }).click();
  await expect(hp).toHaveText("48/53");
  await expect(logRows).toHaveCount(loggedBefore + 2);

  const undo = page
    .locator(".panel", { hasText: "Session Log" })
    .getByRole("button", { name: "Undo" });
  await undo.click();
  await expect(hp).toHaveText("48/48");
  await expect(logRows).toHaveCount(loggedBefore + 1);
  await undo.click();
  await expect(hp).toHaveText("53/53");
  await expect(logRows).toHaveCount(loggedBefore);

  // Undoing a max drop must not mistake the restored HP for full health
  // just because it equals the smaller maximum.
  await page.locator(".hp-controls").getByLabel("Amount").fill("5");
  await page.locator(".hp-controls").getByRole("button", { name: "Damage" }).click();
  await expect(hp).toHaveText("48/53");
  await equipment.getByRole("button", { name: /^No belt/ }).click();
  await equipment.getByRole("button", { name: "Apply" }).click();
  await expect(hp).toHaveText("48/48");
  await undo.click();
  await expect(hp).toHaveText("48/53");
  await expect(logRows).toHaveCount(loggedBefore + 1);

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("stowed attacks drop out of rolls and pin moves skip their hidden slots", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  await gotoSample(page, 1280);
  await page.getByRole("tab", { name: "Play" }).click();
  const rolls = page.locator("#play-rolls");
  const pinned = page.locator("#play-pinned");
  const labels = pinned.locator(".pinned-label");
  const rollOption = (name: string) =>
    rolls.locator(".pick-row").filter({ has: page.getByText(name, { exact: true }) });
  const rollRow = (name: string) =>
    rolls.locator(".saved-roll-row").filter({
      has: page.getByRole("button", { name: `remove ${name}`, exact: true }),
    });
  const pinRoll = async (name: string) => {
    await rollOption(name).getByRole("button", { name: "Add", exact: true }).click();
    await rollRow(name)
      .getByRole("button", { name: `Pin ${name}`, exact: true })
      .click();
  };
  await rolls.getByRole("button", { name: "Add a saved roll" }).click();
  await page
    .locator(".sheet-col .weapon-attack-row", { hasText: "Heavy Mace" })
    .getByRole("button", { name: /^Pin / })
    .click();
  await pinRoll("Custom");
  await pinRoll("Heavy Mace (attack)");
  await pinRoll("Initiative");
  await expect(labels).toHaveText(["Heavy Mace", "Custom", "Heavy Mace (attack)", "Initiative"]);

  const custom = rollRow("Custom");
  await custom.locator(".saved-roll-value-btn").click();
  await custom.getByRole("checkbox", { name: "Two-weapon fighting" }).check();
  const offHand = custom.getByRole("combobox", { name: "Off-hand weapon", exact: true });
  await offHand.selectOption("Heavy Mace");

  const ready = page.getByLabel("Heavy Mace readied");
  await page.getByRole("tab", { name: "Build" }).click();
  await ready.uncheck();
  await page.getByRole("tab", { name: "Play" }).click();
  await expect(labels).toHaveText(["Custom", "Initiative"]);
  await expect(rollRow("Heavy Mace (attack)").getByText("stowed", { exact: true })).toBeVisible();
  await expect(rolls.getByPlaceholder("Search attacks, saves…")).toBeVisible();
  await expect(rollOption("Heavy Mace (attack)")).toHaveCount(0);
  await custom.locator(".saved-roll-value-btn").click();
  await expect(offHand.locator("option:checked")).toHaveText("Heavy Mace (unavailable)");
  await expect(offHand.locator("option:checked")).toBeDisabled();
  await expect(custom.locator(".saved-roll-value-line--off")).toHaveCount(0);

  await pinned.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(pinned.getByRole("button", { name: "Move Custom up" })).toBeDisabled();
  await pinned.getByRole("button", { name: "Move Custom down" }).click();
  await expect(labels).toHaveText(["Initiative", "Custom"]);
  await expect(pinned.getByRole("button", { name: "Move Custom down" })).toBeDisabled();

  await page.getByRole("tab", { name: "Build" }).click();
  await ready.check();
  await page.getByRole("tab", { name: "Play" }).click();
  await expect(labels).toHaveText(["Heavy Mace", "Initiative", "Heavy Mace (attack)", "Custom"]);
  await expect(custom.locator(".saved-roll-value-line--off")).toBeVisible();
  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});
