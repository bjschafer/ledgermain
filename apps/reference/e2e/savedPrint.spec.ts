import { expect, test } from "@playwright/test";

import { expectNoErrors, guard } from "./helpers.js";

test("saving an entry shows it on the Saved page and survives a reload", async ({ page }) => {
  const errors = guard(page);
  await page.goto("/#/spells/fireball");
  await expect(page.getByRole("heading", { name: /^Fireball\b/, level: 1 })).toBeVisible();

  const save = page.getByRole("button", { name: "Save Fireball to favorites" });
  await save.click();
  await expect(save).toHaveAttribute("aria-pressed", "true");
  await expect(save).toHaveText("Saved");

  await page
    .getByRole("navigation", { name: "Reference" })
    .getByRole("link", { name: "Saved" })
    .click();
  await expect(page.getByRole("heading", { name: "Saved", level: 1 })).toBeVisible();

  const favorites = page.getByRole("region", { name: "Favorites" });
  await expect(favorites.getByRole("link", { name: /^Fireball\b/ })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Saved", level: 1 })).toBeVisible();
  await expect(favorites.getByRole("link", { name: /^Fireball\b/ })).toBeVisible();
  expectNoErrors(errors);
});

test("printing an entry keeps the card and hides the toolbar under print media", async ({
  page,
}) => {
  const errors = guard(page);
  await page.addInitScript(() => {
    window.print = () => {
      document.documentElement.dataset.printed = "true";
    };
  });

  await page.goto("/#/spells/fireball");
  await expect(page.getByRole("heading", { name: /^Fireball\b/, level: 1 })).toBeVisible();
  await page.getByRole("link", { name: "Print", exact: true }).click();

  const cardTitle = page.getByRole("heading", { name: /^Fireball\b/, level: 1 });
  await expect(cardTitle).toBeVisible();
  await expect(page.getByText("Casting Time")).toBeVisible();

  const printButton = page.getByRole("button", { name: "Print / Save PDF" });
  await printButton.click();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.printed))
    .toBe("true");

  await page.emulateMedia({ media: "print" });
  await expect(cardTitle).toBeVisible();
  await expect(printButton).toBeHidden();
  await expect(page.getByRole("link", { name: /Back/ })).toBeHidden();
  await expect(page.getByRole("navigation", { name: "Reference" })).toHaveCount(0);
  expectNoErrors(errors);
});
