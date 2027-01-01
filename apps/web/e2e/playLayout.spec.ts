import { expect, test, type Page } from "@playwright/test";

/** Play's third column on wide screens, and the setting that turns it off. */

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

  await page.reload();
  await expect(page.locator("#play-spells .panel")).toBeVisible();
  expect(await sideBySide(page)).toBe(false);
  expect(await page.locator(".app").evaluate((el) => el.getBoundingClientRect().width)).toBe(1280);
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
