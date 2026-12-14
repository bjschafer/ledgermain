/**
 * The page the print view was opened from. Two copies exist for two jobs:
 * `history.state` on the print entry survives a reload and gives Back its
 * target, and the module-level marker carries the origin's scroll offset
 * across the same-tab return so the reader lands where they left off. The
 * origin page's content loads asynchronously, so its restore waits for the
 * entry (see `hooks/usePrintReturn.ts`).
 */

export interface PrintOrigin {
  /** The origin page's full hash, query included. */
  href: string;
  scrollY: number;
}

const KEY = "lmPrintFrom";

export function printOriginState(origin: PrintOrigin): Record<string, PrintOrigin> {
  return { [KEY]: origin };
}

/** The origin stored in a history state value, if it is well formed. */
export function readPrintOrigin(state: unknown): PrintOrigin | null {
  if (typeof state !== "object" || state === null) return null;
  const raw = (state as Record<string, unknown>)[KEY];
  if (typeof raw !== "object" || raw === null) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.href !== "string" || !o.href.startsWith("#/")) return null;
  if (typeof o.scrollY !== "number" || !Number.isFinite(o.scrollY) || o.scrollY < 0) return null;
  return { href: o.href, scrollY: o.scrollY };
}

let pending: PrintOrigin | null = null;

/** Remember where a print visit started, for a same-tab return. */
export function markPrintReturn(origin: PrintOrigin): void {
  pending = origin;
}

/** Whether a return to `href` is waiting to restore its scroll offset. */
export function hasPrintReturn(href: string): boolean {
  return pending?.href === href;
}

/** The scroll offset waiting for `href`, consumed once. */
export function takePrintReturn(href: string): number | null {
  if (!pending || pending.href !== href) return null;
  const scrollY = pending.scrollY;
  pending = null;
  return scrollY;
}

/** Drop a marker the reader navigated away from, so it cannot misfire on a later visit. */
export function clearPrintReturnUnless(href: string): void {
  if (pending && pending.href !== href) pending = null;
}
