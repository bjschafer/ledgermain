import { expect, test, type Page } from "@playwright/test";

import { reload } from "./reload.js";

/** Rearranging Play's panels: only in arrange mode, by drag or by button, and remembered. */

async function openSamplePlay(page: Page, width: number, height = 1000) {
  await page.setViewportSize({ width, height });
  await page.goto("/");
  const picker = page.locator(".char-switcher-trigger");
  await picker.click();
  await page.getByRole("option", { name: /^Kordrek Ironvein/ }).click();
  await expect(picker).toHaveText("Kordrek Ironvein");
  await page.getByRole("tab", { name: /^Play/ }).click();
  await expect(page.locator("#play-spells .panel")).toBeVisible();
}

const tile = (page: Page, id: string) => page.locator(`#${id} .arrange-tile`);
const zone = (page: Page, name: string) =>
  page
    .locator(`[data-zone="${name}"] > .play-section:has(.panel)`)
    .evaluateAll((els) => els.map((el) => el.id));

/** Drag by the handle to just inside the top edge of another tile. */
async function dragOnto(page: Page, from: string, onto: string) {
  const handle = (await tile(page, from).locator(".arrange-handle").boundingBox())!;
  const target = (await tile(page, onto).boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + 60, target.y + 20, { steps: 6 });
  await page.mouse.move(target.x + 60, target.y + 6);
}

test("dragging between columns sticks, updates the rail, and survives a reload", async ({
  page,
}) => {
  await openSamplePlay(page, 1800);
  await expect(page.locator(".arrange-tile")).toHaveCount(0);
  const amount = page.locator("#play-hp").getByPlaceholder("Amount");
  await amount.fill("17");

  await page.getByRole("button", { name: "Arrange panels" }).click();
  await expect(page.locator("#play-spells .panel")).toBeHidden();

  await dragOnto(page, "play-spells", "play-buffs");
  await expect(page.locator(".arrange-drop-line")).toBeVisible();
  await page.mouse.up();
  await expect(page.locator(".arrange-drop-line")).toHaveCount(0);
  expect((await zone(page, "combat")).slice(0, 3)).toEqual([
    "play-hp",
    "play-spells",
    "play-buffs",
  ]);
  await dragOnto(page, "play-feats", "play-resources");
  await page.mouse.up();
  expect((await zone(page, "beside"))[0]).toBe("play-feats");

  await page.getByRole("button", { name: "Done" }).click();
  await expect(amount).toHaveValue("17");
  const check = async () => {
    await expect(page.locator("#play-spells .panel")).toBeVisible();
    const hp = (await page.locator("#play-hp").boundingBox())!;
    const spells = (await page.locator("#play-spells").boundingBox())!;
    const feats = (await page.locator("#play-feats").boundingBox())!;
    expect(spells.x).toBe(hp.x);
    expect(spells.y).toBeGreaterThan(hp.y);
    expect(feats.x).toBeGreaterThan(hp.x);
    await expect(page.locator(".play-nav .build-nav-label").nth(1)).toHaveText("Spells");
  };
  await check();
  await reload(page);
  await check();
});

test("Escape drops a drag without moving anything", async ({ page }) => {
  await openSamplePlay(page, 1440);
  await page.getByRole("button", { name: "Arrange panels" }).click();
  const before = await zone(page, "combat");
  await dragOnto(page, "play-stances", "play-hp");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.locator(".arrange-drop-line")).toHaveCount(0);
  expect(await zone(page, "combat")).toEqual(before);
});

test("a move made during a drag is kept, and Done ends the drag", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // Tall enough that focusing a tile never scrolls another one under the pointer.
  await openSamplePlay(page, 1440, 1400);
  await page.getByRole("button", { name: "Arrange panels" }).click();
  await dragOnto(page, "play-stances", "play-hp");
  await page.getByRole("button", { name: "Move Feats up" }).focus();
  await page.keyboard.press("Enter");
  await page.mouse.up();
  expect((await zone(page, "combat"))[0]).toBe("play-stances");
  expect(await zone(page, "reference")).toEqual(["play-feats", "play-classfeatures"]);

  const settled = await zone(page, "combat");
  await dragOnto(page, "play-buffs", "play-stances");
  await page.getByRole("button", { name: "Done" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".arrange-drop-line")).toHaveCount(0);
  await page.mouse.up();
  expect(await zone(page, "combat")).toEqual(settled);
  expect(errors).toEqual([]);
});

test("the keyboard moves a panel and keeps focus on it; reset can be undone", async ({ page }) => {
  await openSamplePlay(page, 1440);
  await page.getByRole("button", { name: "Arrange panels" }).click();
  const down = page.getByRole("button", { name: "Move Stances down" });
  await down.focus();
  await page.keyboard.press("Enter");
  expect((await zone(page, "beside"))[0]).toBe("play-stances");
  await expect(down).toBeFocused();
  await expect(page.locator(".arrange-bar [role=status]")).toContainText("the second column");

  await page.getByRole("button", { name: "Reset" }).click();
  expect((await zone(page, "combat")).at(-1)).toBe("play-stances");
  await page.getByRole("button", { name: "Undo" }).click();
  expect((await zone(page, "beside"))[0]).toBe("play-stances");
});

test("Settings opens it, and leaving Play closes it", async ({ page }) => {
  await openSamplePlay(page, 1440);
  await page.getByRole("tab", { name: /^Settings/ }).click();
  await page.getByRole("button", { name: "Arrange Play panels" }).click();
  await expect(tile(page, "play-hp")).toBeVisible();
  await page.getByRole("tab", { name: /^Build/ }).click();
  await page.getByRole("tab", { name: /^Play/ }).click();
  await expect(page.locator("#play-hp .panel")).toBeVisible();
  await expect(page.locator(".arrange-tile")).toHaveCount(0);
});

test("a layout file carries the order, columns and sheet side to a fresh browser", async ({
  page,
  browser,
}) => {
  await openSamplePlay(page, 1440);
  await page.getByRole("button", { name: "Arrange panels" }).click();
  await page.getByRole("button", { name: "Move Buffs up" }).click();
  await page.getByRole("tab", { name: /^Settings/ }).click();
  await page.getByRole("button", { name: "Always two columns" }).click();
  await page.getByRole("button", { name: "Sheet on the left" }).click();
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export layout" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("play-layout.ledgermain.json");
  const file = await download.path();

  const context = await browser.newContext();
  const other = await context.newPage();
  await openSamplePlay(other, 1440);
  await other.getByRole("tab", { name: /^Settings/ }).click();
  const input = other.getByLabel("Layout file");
  await input.setInputFiles({
    name: "kordrek.ledgermain.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"identity":{"name":"Kordrek"}}'),
  });
  await expect(other.getByRole("alert")).toContainText("isn't a Ledgermain layout file");

  await input.setInputFiles(file);
  const pressed = (name: string) => other.getByRole("button", { name, pressed: true });
  await expect(pressed("Always two columns")).toBeVisible();
  await expect(pressed("Sheet on the left")).toBeVisible();
  await expect(other.getByRole("alert")).toHaveCount(0);
  await other.getByRole("button", { name: "Undo" }).click();
  await expect(pressed("Sheet on the right (default)")).toBeVisible();

  await input.setInputFiles(file);
  // Printing takes the page away and back while the Undo is still up.
  await other.getByRole("button", { name: /^Print character sheet/ }).click();
  await other.getByRole("button", { name: "← Back" }).click();
  await other.getByRole("button", { name: "Undo" }).click();
  await expect(pressed("Sheet on the right (default)")).toBeVisible();
  await expect(pressed("Use the full width (default)")).toBeVisible();
  await input.setInputFiles(file);
  await expect(pressed("Sheet on the left")).toBeVisible();
  await other.getByRole("tab", { name: /^Play/ }).click();
  await expect(other.locator("#play-spells .panel")).toBeVisible();
  expect((await zone(other, "combat")).slice(0, 2)).toEqual(["play-buffs", "play-hp"]);
  await context.close();
});

test("on a phone the tiles fit and the bar stays under the header", async ({ page }) => {
  await openSamplePlay(page, 390, 844);
  await page.getByRole("button", { name: "Arrange panels" }).click();
  await page.evaluate(() => window.scrollTo(0, 500));
  const header = (await page.locator(".mobile-build-header").boundingBox())!;
  const bar = (await page.locator(".arrange-bar").boundingBox())!;
  expect(bar.y).toBeGreaterThanOrEqual(header.y + header.height - 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
