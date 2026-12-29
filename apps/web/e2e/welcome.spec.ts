import { expect, test, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";

import { reload, reopen } from "./reload.js";

/**
 * First-visit welcome: three ways in, and the app stays usable however it is
 * left. Every test here starts on empty storage (the config default marks the
 * visitor as returning).
 */
test.use({ storageState: { cookies: [], origins: [] } });

const PORTFOLIO = fileURLToPath(new URL("../test/fixtures/herolab-crush.por", import.meta.url));
const SAMPLE_EXPORT = fileURLToPath(new URL("../src/data/sample-character.json", import.meta.url));

const welcome = (page: Page) => page.getByRole("dialog", { name: "Welcome to Ledgermain" });
const picker = (page: Page) => page.locator(".char-switcher-trigger");

async function openPicker(page: Page) {
  await picker(page).click();
  return page.getByRole("listbox", { name: "Switch character" }).getByRole("option");
}

test("Try sample opens the seeded character in Play and never returns", async ({ page }) => {
  await page.goto("/");
  await expect(welcome(page)).toBeVisible();
  await expect(welcome(page).getByRole("button", { name: /Try sample/ })).toBeFocused();

  await welcome(page)
    .getByRole("button", { name: /Try sample/ })
    .click();
  await expect(welcome(page)).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Play" })).toHaveAttribute("aria-selected", "true");
  await expect(picker(page)).toContainText("Kordrek Ironvein");
  await expect(page.getByRole("tab", { name: "Play" })).toBeFocused();

  await reload(page);
  await expect(page.locator(".seal", { hasText: "Armor Class" })).toBeVisible();
  await expect(welcome(page)).toHaveCount(0);
});

test("Build keeps the blank character and lands in Build", async ({ page }) => {
  await page.goto("/");
  await welcome(page)
    .getByRole("button", { name: /^Build/ })
    .click();
  await expect(welcome(page)).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Build" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: "Build" })).toBeFocused();
});

test("Escape and Not now dismiss into a usable Build tab", async ({ page }) => {
  await page.goto("/");
  await expect(welcome(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(welcome(page)).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Build" })).toBeFocused();
  await expect(page.getByLabel("Character name")).toBeVisible();

  await reload(page);
  await expect(page.getByLabel("Character name")).toBeVisible();
  await expect(welcome(page)).toHaveCount(0);
});

test("Tab stays inside the welcome", async ({ page }) => {
  await page.goto("/");
  await expect(welcome(page)).toBeVisible();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => !!document.activeElement?.closest(".welcome"))).toBe(true);
  }
});

test("Import: a bad file explains itself, then a good file lands in Play", async ({ page }) => {
  await page.goto("/");
  await expect(welcome(page)).toBeVisible();

  const bad = page.locator(".welcome input[type=file]");
  await bad.setInputFiles({
    name: "nope.json",
    mimeType: "application/json",
    buffer: Buffer.from("not a character"),
  });
  await expect(welcome(page).getByRole("alert")).toBeVisible();
  await expect(welcome(page).getByRole("button", { name: /Try sample/ })).toBeEnabled();

  await bad.setInputFiles(PORTFOLIO);
  await expect(welcome(page).getByText(/Imported from Hero Lab classic/)).toBeVisible();
  await welcome(page).getByRole("button", { name: "Open in Play" }).click();
  await expect(welcome(page)).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Play" })).toHaveAttribute("aria-selected", "true");
  await expect(picker(page)).toContainText("Crush");
});

test("Import: a native export needs no report and goes straight to Play", async ({ page }) => {
  await page.goto("/");
  await page.locator(".welcome input[type=file]").setInputFiles(SAMPLE_EXPORT);
  await expect(welcome(page)).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Play" })).toHaveAttribute("aria-selected", "true");
});

test("a deep link on a first visit skips the welcome", async ({ page }) => {
  await page.goto("/#/settings");
  await expect(page.getByRole("tab", { name: "Settings" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(welcome(page)).toHaveCount(0);
  await reopen(page);
  await expect(page.getByRole("tab", { name: "Settings" })).toBeVisible();
  await expect(welcome(page)).toHaveCount(0);
});

test("the sample is tagged by identity: renamed copies keep it, namesakes don't get it", async ({
  page,
}) => {
  await page.goto("/");
  await welcome(page)
    .getByRole("button", { name: /^Build/ })
    .click();
  // The blank character takes the sample's name.
  await page.getByLabel("Character name").fill("Kordrek Ironvein");
  const options = await openPicker(page);
  await expect(options).toHaveCount(3);
  await expect(page.locator(".char-switcher-tag")).toHaveCount(1);
  await expect(page.getByRole("option", { name: /Kordrek Ironvein sample/ })).toHaveCount(1);
  await page.keyboard.press("Escape");

  // Edit the real sample's name: it keeps its tag.
  await reload(page);
  await openPicker(page);
  await page.getByRole("option", { name: /Kordrek Ironvein sample/ }).click();
  await page.getByRole("tab", { name: "Build" }).click();
  await page.getByLabel("Character name").fill("My Dwarf");
  await openPicker(page);
  await expect(page.getByRole("option", { name: /My Dwarf sample/ })).toHaveCount(1);
});

test("a deleted sample stays deleted while other characters exist", async ({ page }) => {
  await page.goto("/");
  await welcome(page)
    .getByRole("button", { name: /Try sample/ })
    .click();
  await page.getByRole("tab", { name: "Settings" }).click();
  await page.getByLabel("Type DELETE to confirm").fill("DELETE");
  await page.getByRole("button", { name: "Delete this character" }).click();
  await expect(picker(page)).not.toContainText("Kordrek");

  await reload(page);
  const options = await openPicker(page);
  await expect(options).toHaveCount(2);
  await expect(page.locator(".char-switcher-tag")).toHaveCount(0);
});
