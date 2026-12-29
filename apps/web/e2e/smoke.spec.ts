import { expect, test } from "@playwright/test";

/**
 * Smoke: proves the app actually renders in a real browser and that
 * RefData is fetched + parsed client-side (the slice unit tests + `vite build`
 * can't cover). The sheet's "Armor Class" seal only renders a computed value
 * once `store.status === "ready"` (doc + sheet + RefData all loaded — see
 * App.tsx), so it's a faithful "data loaded" signal.
 */

// Network noise we don't control (favicon) — not app bugs.
const benign = (t: string) => /favicon|net::ERR_|Failed to load resource/i.test(t);

test("draws with its own fonts and contacts no other host", async ({ page, baseURL }) => {
  const elsewhere: string[] = [];
  page.on("request", (req) => {
    if (/^https?:/.test(req.url()) && !req.url().startsWith(baseURL!)) elsewhere.push(req.url());
  });
  await page.goto("/");
  await expect(
    page.locator(".seal", { hasText: "Armor Class" }).locator(".seal-value"),
  ).toBeVisible({ timeout: 15_000 });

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

test("renders and loads reference data in the browser with no errors", async ({ page }) => {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error" && !benign(msg.text())) consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => pageErrors.push(err.message));

  await page.goto("/");

  // React mounted.
  await expect(page.locator(".wordmark")).toContainText("Ledgermain");

  // RefData fetched + parsed client-side, and the sheet computed off it.
  await expect(
    page.locator(".seal", { hasText: "Armor Class" }).locator(".seal-value"),
  ).toBeVisible({ timeout: 15_000 });

  // Did not fall into the "couldn't load reference data" error state.
  await expect(page.getByText("Couldn't load reference data.")).toHaveCount(0);

  // No uncaught exceptions or unexpected console errors.
  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});
