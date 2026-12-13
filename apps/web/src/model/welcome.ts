/**
 * Pure logic for the first-visit welcome. The storage key predates the welcome
 * (it was the "this is a preview" notice) so players who already dismissed that
 * stay dismissed.
 */

const DISMISSED_KEY = "pf1-tracker:previewNoticeDismissed";

/**
 * Whether to open the welcome. `hash` is the URL fragment as the page loaded:
 * anything in it (a deep link, a sign-in return) means the visitor came for
 * something specific and is never interrupted.
 */
export function shouldShowWelcome(opts: {
  firstVisit: boolean;
  dismissed: boolean;
  hash: string;
}): boolean {
  return opts.firstVisit && !opts.dismissed && opts.hash === "";
}

/** Has the welcome already been answered on this device/browser? */
export function getWelcomeDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

/** Record the answer so the welcome doesn't reappear on this device. */
export function setWelcomeDismissed(): void {
  try {
    localStorage.setItem(DISMISSED_KEY, "1");
  } catch {
    // Storage unavailable: the welcome only opens on an empty store anyway.
  }
}
