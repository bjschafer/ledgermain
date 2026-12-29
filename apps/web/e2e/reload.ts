import type { Page } from "@playwright/test";

/**
 * Reload into the same tab, scrolled to its top. Use this instead of
 * `page.reload()`, which breaks tests in two ways:
 *
 * In Firefox it kills whatever script is running, `finally` blocks included,
 * but tasks already queued can still run before the old page unloads. Cut React
 * off mid-render with a state update waiting and it logs "Cannot update a
 * component while rendering a different component", naming whichever component
 * it was on. `location.reload()` lets the running task finish first.
 *
 * A URL that names a section makes the app scroll back to it once the tab's
 * chunk lands. That can move the page between a click's press and release,
 * which loses the click, so the section is dropped first.
 */
export async function reload(page: Page): Promise<void> {
  await Promise.all([
    page.waitForEvent("load"),
    page.evaluate(() => {
      const [root, mode, section] = window.location.hash.split("/");
      if (section) window.history.replaceState(null, "", `${root}/${mode}`);
      window.location.reload();
    }),
  ]);
}

/**
 * Load the app again with no remembered place, as a new visit would. Use this
 * instead of a second `page.goto("/")`: the app keeps writing its place into
 * the URL, and in Firefox a write that lands during the navigation cancels it.
 */
export async function reopen(page: Page): Promise<void> {
  await Promise.all([
    page.waitForEvent("load"),
    page.evaluate(() => {
      window.history.replaceState(null, "", window.location.pathname);
      window.location.reload();
    }),
  ]);
}
