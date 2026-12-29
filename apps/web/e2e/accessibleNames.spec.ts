import { expect, test, type Page } from "@playwright/test";

import { reload } from "./reload.js";

/**
 * Repeated controls name the thing they change: steppers by their field, row
 * actions by their spell, pool, item, or buff. Names keep the visible words
 * ("Cast", "Recover", "Remove", "Prepare") so speech control still matches.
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

const acValue = (page: Page) =>
  page.locator(".seal", { hasText: "Armor Class" }).locator(".seal-value");

async function gotoSample(page: Page) {
  await page.goto("/");
  await expect(acValue(page)).toBeVisible({ timeout: 20_000 });
  await page.evaluate(([key, id]) => localStorage.setItem(key, id), [
    ACTIVE_ID_KEY,
    SAMPLE_ID,
  ] as const);
  await reload(page);
  await expect(acValue(page)).not.toHaveText("10", { timeout: 20_000 });
}

test("ability steppers name the ability they change", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  await gotoSample(page);
  await page.getByRole("tab", { name: "Build" }).click();

  const abilities = page.locator(".panel").filter({
    has: page.getByRole("heading", { name: "Ability Scores" }),
  });
  const str = abilities.getByRole("spinbutton", { name: "STR base score" });
  const wis = abilities.getByRole("spinbutton", { name: "WIS base score" });
  await expect(str).toHaveValue("14");
  await expect(wis).toHaveValue("16");

  await abilities.getByRole("button", { name: "Increase STR base score" }).click();
  await expect(str).toHaveValue("15");
  await expect(wis).toHaveValue("16");

  await abilities.getByRole("button", { name: "Decrease STR base score" }).click();
  await expect(str).toHaveValue("14");
  await expect(wis).toHaveValue("16");

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("resource spend and restore name their own pool", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  await gotoSample(page);
  await page.getByRole("tab", { name: "Play" }).click();

  const resources = page.locator("#play-resources");
  const add = resources.locator(".res-add");
  await add.getByPlaceholder("e.g. Boon uses").fill("Boon uses");
  await add.getByRole("button", { name: "Add", exact: true }).click();

  const rowFor = (name: string) =>
    resources.locator(".res-row").filter({
      has: page.locator(".res-name", { hasText: new RegExp(`^${name}`) }),
    });
  const count = async (name: string) =>
    (await rowFor(name).locator(".res-count").first().innerText()).replace(/\s/g, "");

  const channel = rowFor("Channel Energy");
  const boon = rowFor("Boon uses");
  await expect(channel).toHaveCount(1);
  await expect(boon).toHaveCount(1);

  const channelBefore = await count("Channel Energy");
  const boonBefore = await count("Boon uses");
  await channel.getByRole("button", { name: "spend Channel Energy" }).click();
  expect(await count("Channel Energy")).not.toBe(channelBefore);
  expect(await count("Boon uses")).toBe(boonBefore);

  const channelAfterSpend = await count("Channel Energy");
  await boon.getByRole("button", { name: "spend Boon uses" }).click();
  expect(await count("Boon uses")).not.toBe(boonBefore);
  expect(await count("Channel Energy")).toBe(channelAfterSpend);

  await channel.getByRole("button", { name: "restore Channel Energy" }).click();
  expect(await count("Channel Energy")).toBe(channelBefore);

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("prepare, cast and recover name the spell they act on", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  await gotoSample(page);
  await page.getByRole("tab", { name: "Play" }).click();

  const spells = page.locator("#play-spells");
  await spells.getByRole("tab", { name: /^Prepare/ }).click();

  const level1 = spells
    .locator("section.prep-level")
    .filter({ has: page.locator(".prep-head-label", { hasText: /^Level 1$/ }) });
  await level1.locator("details.prep-add > summary").click();

  // Two different spells, two different preparation buttons.
  await expect(level1.getByRole("button", { name: "prepare Bless", exact: true })).toBeVisible();
  await expect(
    level1.getByRole("button", { name: "prepare Divine Favor", exact: true }),
  ).toBeVisible();

  const blessRows = level1.locator(".prep-rows .prep-row").filter({
    has: page.locator(".prep-name", { hasText: /^Bless$/ }),
  });
  const favorRows = level1.locator(".prep-rows .prep-row").filter({
    has: page.locator(".prep-name", { hasText: /^Divine Favor$/ }),
  });
  await expect(blessRows).toHaveCount(1);
  await expect(favorRows).toHaveCount(1);

  // Free Bless's slot, then prepare Bless again: only that spell's row moves.
  await level1.getByRole("button", { name: "unprepare Bless", exact: true }).click();
  await expect(blessRows).toHaveCount(0);
  await expect(favorRows).toHaveCount(1);
  await level1.getByRole("button", { name: "prepare Bless", exact: true }).click();
  await expect(blessRows).toHaveCount(1);
  await expect(favorRows).toHaveCount(1);

  // Cast and Recover carry the spell, and each changes only its own row.
  await spells.getByRole("tab", { name: "Cast" }).click();
  const rowFor = (name: string) =>
    spells
      .locator(".prep-row")
      .filter({ has: page.locator(".prep-name", { hasText: new RegExp(`^${name}$`) }) })
      .first();
  const favor = rowFor("Divine Favor");
  const cure = rowFor("Cure Light Wounds");

  await expect(favor.getByRole("button", { name: "Cast Divine Favor" })).toBeVisible();
  await expect(cure.getByRole("button", { name: "Cast Cure Light Wounds" })).toBeVisible();

  await favor.getByRole("button", { name: "Cast Divine Favor" }).click();
  await expect(favor).toHaveClass(/is-expended/);
  await expect(cure).not.toHaveClass(/is-expended/);

  await favor.getByRole("button", { name: "Recover Divine Favor" }).click();
  await expect(favor.getByRole("button", { name: "Confirm recover Divine Favor" })).toHaveText(
    "Confirm?",
  );
  await favor.getByRole("button", { name: "Confirm recover Divine Favor" }).click();
  await expect(favor).not.toHaveClass(/is-expended/);
  await expect(cure).not.toHaveClass(/is-expended/);

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("buff removal names the buff it removes", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  await gotoSample(page);
  await page.getByRole("tab", { name: "Play" }).click();

  const buffs = page.locator("#play-buffs");
  await expect(buffs.getByRole("button", { name: "Remove Bull's Strength" })).toBeVisible();
  await expect(buffs.getByRole("button", { name: "Remove Bless" })).toBeVisible();

  await buffs.getByRole("button", { name: "Remove Bull's Strength" }).click();
  await expect(buffs.getByRole("button", { name: "Remove Bull's Strength" })).toHaveCount(0);
  await expect(buffs.getByRole("button", { name: "Remove Bless" })).toBeVisible();

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("attack seals name the weapon and the stat", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  await gotoSample(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("tab", { name: "Play" }).click();
  await page.getByRole("button", { name: "Sheet" }).click();

  const dialog = page.getByRole("dialog");
  const mace = dialog.locator(".weapon-attack-row", { hasText: "Heavy Mace" });
  await expect(mace.getByRole("button", { name: /^Heavy Mace Attack / })).toBeVisible();
  await expect(mace.getByRole("button", { name: /^Heavy Mace Dmg / })).toBeVisible();

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});
