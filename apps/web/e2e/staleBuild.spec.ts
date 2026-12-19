import { expect, test, type Page } from "@playwright/test";

/**
 * A tab left open across a deploy asks for chunks the deploy deleted. Aborting
 * the Settings chunk request stands in for that missing file: the page should
 * reload into the new build once, keep the edit made just before, and only
 * show the crash screen when the reload didn't help.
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

async function bootApp(page: Page) {
  await page.goto("/");
  await expect(
    page.locator(".seal", { hasText: "Armor Class" }).locator(".seal-value"),
  ).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".state-screen")).toHaveCount(0, { timeout: 15_000 });
}

function countLoads(page: Page) {
  const loads = { count: 0 };
  page.on("load", () => loads.count++);
  return loads;
}

const SETTINGS_CHUNK = "**/src/components/SettingsMode.tsx*";

test("a chunk removed by a deploy reloads the page and keeps the last edit", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  await bootApp(page);

  let failed = false;
  await page.route(SETTINGS_CHUNK, (route) => {
    if (failed) return route.continue();
    failed = true;
    return route.abort();
  });
  const loads = countLoads(page);

  // Still inside the autosave debounce when the tab switch fails.
  await page.getByLabel("Character name").fill("Kept Through Reload");
  const reloaded = page.waitForEvent("load");
  await page.getByRole("tab", { name: /^Settings/ }).click();
  await reloaded;

  await expect(page.locator("#settings-coverage")).toBeVisible({ timeout: 15_000 });
  expect(failed).toBe(true);
  expect(loads.count).toBe(1);
  await expect(page.getByText("Something in the sheet broke.")).toHaveCount(0);

  await page.getByRole("tab", { name: /^Build/ }).click();
  await expect(page.getByLabel("Character name")).toHaveValue("Kept Through Reload");

  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
});

test("a chunk that still fails after the reload shows the crash screen", async ({ page }) => {
  await bootApp(page);
  await page.route(SETTINGS_CHUNK, (route) => route.abort());
  const loads = countLoads(page);

  await page.getByRole("tab", { name: /^Settings/ }).click();

  await expect(page.getByText("Something in the sheet broke.")).toBeVisible({ timeout: 15_000 });
  expect(loads.count).toBe(1);
});
