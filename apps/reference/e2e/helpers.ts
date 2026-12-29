import { expect, type Page } from "@playwright/test";

// Network noise, not app bugs. Firefox logs a failed font download when a
// navigation cancels one in flight: 2152398850 is NS_BINDING_ABORTED, so a font
// that is really missing carries another status and still fails the test.
const benign = (t: string) =>
  /favicon|net::ERR_|Failed to load resource|downloadable font: download failed.*status=2152398850\b/i.test(
    t,
  );

export interface ErrorGuard {
  consoleErrors: string[];
  pageErrors: string[];
}

/** Collects unexpected console errors and uncaught exceptions for the whole test. */
export function guard(page: Page): ErrorGuard {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error" && !benign(msg.text())) consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => pageErrors.push(err.message));
  return { consoleErrors, pageErrors };
}

export function expectNoErrors(errors: ErrorGuard): void {
  expect(errors.pageErrors, errors.pageErrors.join("\n")).toEqual([]);
  expect(errors.consoleErrors, errors.consoleErrors.join("\n")).toEqual([]);
}
