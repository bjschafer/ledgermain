import { expect, test } from "@playwright/test";

import { expectNoErrors, guard } from "./helpers.js";

test("a summoning spell opens the helper, and a picked creature shows its adjusted statblock", async ({
  page,
}) => {
  const errors = guard(page);
  await page.goto("/");
  await page
    .getByRole("searchbox", { name: "Search the reference" })
    .fill("summon nature's ally i");

  await page.getByRole("link", { name: /^Summon Nature's Ally I\b/ }).click();
  await expect(
    page.getByRole("heading", { name: /^Summon Nature's Ally I\b/, level: 1 }),
  ).toBeVisible();

  await page.getByRole("link", { name: "Open the Summon Nature's Ally I helper" }).click();
  await expect(
    page.getByRole("heading", { name: "Summon Nature's Ally I", level: 2 }),
  ).toBeVisible();

  await page
    .getByRole("group", { name: "Feats" })
    .getByText("Augment Summoning", { exact: true })
    .click();
  await expect(page.getByRole("checkbox", { name: "Augment Summoning" })).toBeChecked();
  await page.getByRole("link", { name: /^Dog\b/ }).click();

  await expect(page.getByRole("heading", { name: "Dog", level: 3 })).toBeVisible();
  await expect(page.getByText("Augment Summoning applied")).toBeVisible();
  await expect(page.locator(".statblock")).toBeVisible();
  await expect(page.locator(".sb-pip", { hasText: "Str" }).locator(".sb-pip-score")).toHaveText(
    "17",
  );

  await page.goto("/#/summon/sm/2?feats=");
  await expect(page.getByRole("heading", { name: "Summon Monster II", level: 2 })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Giant frog\*/ })).toBeVisible();
  expectNoErrors(errors);
});
