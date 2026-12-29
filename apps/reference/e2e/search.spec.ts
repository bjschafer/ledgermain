import { expect, test, type Page } from "@playwright/test";

import { expectNoErrors, guard } from "./helpers.js";

function searchBox(page: Page) {
  return page.getByRole("searchbox", { name: "Search the reference" });
}

function fireballResult(page: Page) {
  return page.getByRole("link", { name: /^Fireball\b/ });
}

function collectionChip(page: Page, label: string) {
  return page.getByRole("button", { name: new RegExp(`^${label}`) });
}

function spellLevelButton(page: Page, level: number) {
  return page
    .getByRole("group", { name: "Filter by spell level" })
    .getByRole("button", { name: String(level), exact: true });
}

test("draws with its own fonts and contacts no other host", async ({ page, baseURL }) => {
  const elsewhere: string[] = [];
  page.on("request", (req) => {
    if (/^https?:/.test(req.url()) && !req.url().startsWith(baseURL!)) elsewhere.push(req.url());
  });
  await page.goto("/");
  await expect(searchBox(page)).toBeVisible();

  for (const token of ["--display", "--body", "--mono"]) {
    // Poll: a face only starts loading once text on the page uses it.
    await expect
      .poll(() =>
        page.evaluate((name) => {
          const first = (stack: string) => stack.split(",")[0]!.replaceAll('"', "").trim();
          const family = first(getComputedStyle(document.documentElement).getPropertyValue(name));
          return [...document.fonts].some(
            (f) => f.status === "loaded" && first(f.family) === family,
          );
        }, token),
      )
      .toBe(true);
  }
  expect(elsewhere).toEqual([]);
});

test("typing a query shows results, Enter focuses the first, opening shows the entry", async ({
  page,
}) => {
  const errors = guard(page);
  await page.goto("/");
  await searchBox(page).fill("fireball");

  const first = fireballResult(page);
  await expect(first).toBeVisible();

  await searchBox(page).press("Enter");
  await expect(first).toBeFocused();

  await first.press("Enter");
  await expect(page.getByRole("heading", { name: /^Fireball\b/, level: 1 })).toBeVisible();
  await expect(page).toHaveURL(/#\/spells\/fireball$/);
  expectNoErrors(errors);
});

test("Back from an entry restores query, filters, results, and the opened row", async ({
  page,
}) => {
  const errors = guard(page);
  await page.goto("/");
  await searchBox(page).fill("fireball");
  await collectionChip(page, "Spells").click();
  await spellLevelButton(page, 3).click();

  const result = fireballResult(page);
  await expect(result).toBeVisible();
  await result.click();
  await expect(page.getByRole("heading", { name: /^Fireball\b/, level: 1 })).toBeVisible();

  await page.goBack();
  await expect(searchBox(page)).toHaveValue("fireball");
  await expect(collectionChip(page, "Spells")).toHaveAttribute("aria-pressed", "true");
  await expect(spellLevelButton(page, 3)).toHaveAttribute("aria-pressed", "true");
  await expect(result).toBeVisible();
  await expect(result).toBeFocused();
  expectNoErrors(errors);
});

test("a filtered search URL restores query and filter in a fresh page", async ({ page }) => {
  const errors = guard(page);
  await page.goto("/#/?q=fireball&c=spells&level=3");

  await expect(searchBox(page)).toHaveValue("fireball");
  await expect(collectionChip(page, "Spells")).toHaveAttribute("aria-pressed", "true");
  await expect(spellLevelButton(page, 3)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("level 3", { exact: true })).toBeVisible();
  await expect(fireballResult(page)).toBeVisible();
  expectNoErrors(errors);
});

test("a spell level filter narrows the results", async ({ page }) => {
  const errors = guard(page);
  await page.goto("/#/?q=summon%20monster&c=spells");

  const status = page.getByRole("status");
  const before = await status.textContent();
  const beforeCount = Number(before?.match(/\d+/)?.[0]);
  expect(beforeCount).toBeGreaterThan(1);
  await expect(page.getByRole("link", { name: /^Summon Monster IX\b/ })).toBeVisible();

  await spellLevelButton(page, 1).click();
  await expect(page.getByRole("link", { name: /^Summon Monster IX\b/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /^Summon Monster I\b/ })).toBeVisible();
  await expect(status).toHaveText(/results? for “summon monster”\.$/);
  const afterCount = Number((await status.textContent())?.match(/\d+/)?.[0]);
  expect(afterCount).toBeGreaterThan(0);
  expect(afterCount).toBeLessThan(beforeCount);
  await expect(page).toHaveURL(/#\/\?q=summon\+monster&c=spells&level=1$/);
  expectNoErrors(errors);
});

test("an empty search explains itself and its offered way out produces results", async ({
  page,
}) => {
  const errors = guard(page);
  await page.goto("/");
  await searchBox(page).fill("fireball");
  await collectionChip(page, "Feats").click();

  await expect(page.locator(".empty-message")).toContainText(
    "No matches in Feats for “fireball”. It appears in Spells",
  );
  await page.getByRole("link", { name: /^Search Spells/ }).click();

  await expect(searchBox(page)).toHaveValue("fireball");
  await expect(collectionChip(page, "Spells")).toHaveAttribute("aria-pressed", "true");
  await expect(fireballResult(page)).toBeVisible();
  expectNoErrors(errors);
});

test("the search-and-open flow works at a 390x844 viewport", async ({ page }) => {
  const errors = guard(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await searchBox(page).fill("fireball");

  const result = fireballResult(page);
  await expect(result).toBeVisible();
  await result.click();
  await expect(page.getByRole("heading", { name: /^Fireball\b/, level: 1 })).toBeVisible();
  expectNoErrors(errors);
});
