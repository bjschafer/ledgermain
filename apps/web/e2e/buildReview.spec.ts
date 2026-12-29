import { readFileSync } from "node:fs";

import { expect, type Page, test } from "@playwright/test";

import { reload } from "./reload.js";

/**
 * The Build tab's Character review panel (#248) in a real browser: the three
 * groups, the jump on click, and the quiet clear state. Each case drives one
 * acceptance criterion from the issue, on both a phone and a desktop
 * viewport.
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

async function waitForSheet(page: Page) {
  await expect(
    page.locator(".seal", { hasText: "Armor Class" }).locator(".seal-value"),
  ).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".state-screen")).toHaveCount(0, { timeout: 15_000 });
}

async function openSampleOnBuild(page: Page) {
  // First load seeds the store (including the sample); only then can the
  // active-id key point at it.
  await page.goto("/");
  await waitForSheet(page);
  await page.evaluate(() =>
    localStorage.setItem("pf1-tracker:activeCharacterId", "sample-kordrek-ironvein"),
  );
  await page.goto("/");
  await waitForSheet(page);
  await page.getByRole("tab", { name: /^Build/ }).click();
}

const REVIEW = (page: Page) => page.locator(".panel").filter({ hasText: "Character review" });

async function goEntry(page: Page, title: string) {
  await REVIEW(page)
    .locator(".review-row", { hasText: title })
    .getByRole("button", { name: new RegExp(`^Go to ${title}`) })
    .click();
}

for (const viewport of [
  { name: "phone", width: 390, height: 844 },
  { name: "desktop", width: 1280, height: 900 },
]) {
  test(`${viewport.name}: sample review lists the open slot and the spent loadout, and jumps to Play for preparation`, async ({
    page,
  }) => {
    const { consoleErrors, pageErrors } = guard(page);
    await openSampleOnBuild(page);
    await page.setViewportSize({ width: viewport.width, height: viewport.height });

    const review = REVIEW(page);
    await expect(review).toBeVisible();
    // Sample character: every budget spent, so the only outstanding item is the
    // unfilled preparation, with the spent slots named beside it.
    await expect(review).toContainText("Outstanding decisions");
    await expect(review).toContainText("Spell slots not yet prepared");
    await expect(review).toContainText("Optional and table-dependent");
    await expect(review).toContainText("2 expended, 9 never prepared");

    // Clicking the preparation entry lands on the Play tab's Spells section.
    // The Play tab is a lazy chunk: the jump scrolls once it paints, so the
    // URL settles on the spells section a beat after the click.
    await goEntry(page, "Spell slots not yet prepared");
    await expect(page).toHaveURL(/#\/play\/play-spells/, { timeout: 15_000 });
    await expect(page.locator("#play-spells")).toBeVisible();

    expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
    expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  });
}

test("correcting an entry makes it disappear and the panel reads all set", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  await openSampleOnBuild(page);

  const review = REVIEW(page);
  await expect(review).toContainText("Spell slots not yet prepared");

  // Fill the open slot from the Cast view's open-slot link (the sample cleric
  // has one level-2 slot open), come back: the entry is gone and the header
  // reads the quiet clear.
  await goEntry(page, "Spell slots not yet prepared");
  await expect(page).toHaveURL(/#\/play/, { timeout: 15_000 });
  const level2 = page.locator("#play-spells .prep-level").filter({ hasText: "Level 2" });
  await level2.getByRole("button", { name: "1 open" }).click();
  await expect(level2.locator(".prep-add")).toHaveAttribute("open", "");
  await level2
    .locator(".prep-add-row")
    .first()
    .getByRole("button", { name: /prepare/i })
    .click();
  await page.getByRole("tab", { name: /^Build/ }).click();
  await expect(review).not.toContainText("Spell slots not yet prepared");
  await expect(review).toContainText("all set");

  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
});

test("a blank build reviews the missing race and class, and each Go lands on its section", async ({
  page,
}) => {
  const { consoleErrors, pageErrors } = guard(page);
  await page.goto("/");
  await waitForSheet(page);
  await page.getByRole("tab", { name: /^Build/ }).click();
  await page.evaluate(() => localStorage.removeItem("pf1-tracker:activeCharacterId"));
  // A fresh store seeds the sample and a blank character; create a blank one.
  await reload(page);
  await waitForSheet(page);
  await page.getByRole("tab", { name: /^Build/ }).click();

  const review = REVIEW(page);
  await expect(review).toContainText("No race chosen");
  await expect(review).toContainText("No class levels");
  await expect(review).toContainText("Traits short of the usual count");

  await goEntry(page, "No race chosen");
  await expect(page.locator("#section-race")).toBeVisible();

  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
});

test("with two caster classes, Go opens the Spells section on the class the entry names", async ({
  page,
}) => {
  const { consoleErrors, pageErrors } = guard(page);
  await page.goto("/#/settings");
  const sample = JSON.parse(
    readFileSync(new URL("../src/data/sample-character.json", import.meta.url), "utf8"),
  );
  const classes = [...sample.identity.classes, { tag: "sorcerer", level: 1 }];
  await page.locator("#settings-export-import input[type=file]").setInputFiles({
    name: "two-casters.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({ ...sample, id: "two-casters", identity: { ...sample.identity, classes } }),
    ),
  });
  await expect(page.locator(".char-switcher-trigger")).toContainText("Kordrek Ironvein");
  await page.getByRole("tab", { name: /^Build/ }).click();

  const switcher = page.getByRole("tablist", { name: "Caster class" });
  const cleric = switcher.getByRole("tab", { name: /^Cleric/ });
  const sorcerer = switcher.getByRole("tab", { name: /^Sorcerer/ });
  await expect(cleric).toHaveAttribute("aria-selected", "true");
  await goEntry(page, "Spells known unchosen");
  await expect(sorcerer).toHaveAttribute("aria-selected", "true");

  // The same entry works again after the player has switched back by hand.
  await cleric.click();
  await expect(cleric).toHaveAttribute("aria-selected", "true");
  await goEntry(page, "Spells known unchosen");
  await expect(sorcerer).toHaveAttribute("aria-selected", "true");

  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
});
