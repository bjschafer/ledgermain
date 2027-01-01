import { expect, test, type Page } from "@playwright/test";

import { reload } from "./reload.js";

/** Play's third column on wide screens, which side the sheet is on, and their settings. */

async function openSamplePlay(page: Page, width: number) {
  await page.setViewportSize({ width, height: 1000 });
  await page.goto("/");
  const picker = page.locator(".char-switcher-trigger");
  await picker.click();
  await page.getByRole("option", { name: /^Kordrek Ironvein/ }).click();
  await expect(picker).toHaveText("Kordrek Ironvein");
  await page.getByRole("tab", { name: /^Play/ }).click();
  await expect(page.locator("#play-spells .panel")).toBeVisible();
}

const left = (page: Page, id: string) =>
  page.locator(`#${id}`).evaluate((el) => el.getBoundingClientRect().left);

/** Spells sits to the right of Hit Points rather than below it. */
const sideBySide = async (page: Page) =>
  (await left(page, "play-spells")) > (await left(page, "play-hp"));

test("the third column appears only on wide windows, and resizing keeps typed input", async ({
  page,
}) => {
  await openSamplePlay(page, 1800);
  expect(await sideBySide(page)).toBe(true);

  const amount = page.locator("#play-hp").getByPlaceholder("Amount");
  await amount.fill("17");
  await page.setViewportSize({ width: 1699, height: 1000 });
  await expect.poll(() => sideBySide(page)).toBe(false);
  await expect(amount).toHaveValue("17");
  await page.setViewportSize({ width: 1700, height: 1000 });
  await expect.poll(() => sideBySide(page)).toBe(true);
  await expect(amount).toHaveValue("17");
});

test("the two-column setting holds on a wide window and across a reload", async ({ page }) => {
  await openSamplePlay(page, 1800);
  await page.getByRole("tab", { name: /^Settings/ }).click();
  await page.getByRole("button", { name: "Always two columns" }).click();
  await page.getByRole("tab", { name: /^Play/ }).click();
  await expect(page.locator("#play-spells .panel")).toBeVisible();
  expect(await sideBySide(page)).toBe(false);

  await reload(page);
  await expect(page.locator("#play-spells .panel")).toBeVisible();
  expect(await sideBySide(page)).toBe(false);
  expect(await page.locator(".app").evaluate((el) => el.getBoundingClientRect().width)).toBe(1280);
});

test("the sheet moves to the left in every mode and stays there across a reload", async ({
  page,
}) => {
  const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
  /** The rail, the sheet and the panels read left to right without overlapping. */
  const expectSheetLeft = async () => {
    const nav = await box(".build-nav");
    const sheet = await box(".sheet-col");
    const panels = await box(".build-col");
    expect(nav.x + nav.width).toBeLessThanOrEqual(sheet.x);
    expect(sheet.x + sheet.width).toBeLessThanOrEqual(panels.x);
    // Side by side in one row, not wrapped onto a second.
    expect(sheet.y).toBe(nav.y);
    expect(panels.y).toBe(nav.y);
    return { sheet, panels };
  };

  await openSamplePlay(page, 1440);
  const before = { sheet: await box(".sheet-col"), panels: await box(".build-col") };
  expect(before.sheet.x).toBeGreaterThan(before.panels.x);

  await page.getByRole("tab", { name: /^Settings/ }).click();
  await page.getByRole("button", { name: "Sheet on the left" }).click();
  await expectSheetLeft();
  await page.getByRole("tab", { name: /^Build/ }).click();
  await expect(page.locator(".build-col .panel").first()).toBeVisible();
  await expectSheetLeft();

  await page.getByRole("tab", { name: /^Play/ }).click();
  await expect(page.locator("#play-spells .panel")).toBeVisible();
  await reload(page);
  await expect(page.locator("#play-spells .panel")).toBeVisible();
  const after = await expectSheetLeft();
  expect(after.sheet.width).toBeCloseTo(before.sheet.width, 0);
  expect(after.panels.width).toBeCloseTo(before.panels.width, 0);

  // The scroll button keeps off the sheet column, which never scrolls out from under it.
  await page.evaluate(() => window.scrollTo(0, 900));
  await expect(page.getByRole("button", { name: "Scroll to top" })).toBeVisible();
  const button = await box(".scroll-top-btn");
  expect(button.x + button.width).toBeLessThanOrEqual(after.sheet.x);
  await page.evaluate(() => window.scrollTo(0, 0));

  await page.setViewportSize({ width: 1800, height: 1000 });
  await expect.poll(() => sideBySide(page)).toBe(true);
  await expectSheetLeft();

  // Phones have no sheet column.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".sheet-col")).toBeHidden();
  expect((await box(".build-col")).width).toBeGreaterThan(300);
});

test("every rail jump highlights its own section when two columns share the line", async ({
  page,
}) => {
  await openSamplePlay(page, 1800);
  const items = page.locator(".play-nav .build-nav-item");
  const active = page.locator('.play-nav [aria-current="true"] .build-nav-label');
  const labels = await page.locator(".play-nav .build-nav-label").allInnerTexts();
  expect(labels).toContain("Spells");
  for (const [i, label] of labels.entries()) {
    await items.nth(i).click();
    // Past the scroll-settle window, when the spy recomputes on its own.
    await page.waitForTimeout(400);
    await expect(active).toHaveText(label);
  }

  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(active).toHaveText(labels[0]!);
});
