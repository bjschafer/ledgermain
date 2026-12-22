import { expect, type Page } from "@playwright/test";

// Network noise we don't control (CDN fonts, favicon) — not app bugs.
const benign = (t: string) =>
  /fonts\.(googleapis|gstatic)|favicon|net::ERR_|Failed to load resource/i.test(t);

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
