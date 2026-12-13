/**
 * The spell page a reader opened the summon helper from, kept in
 * `history.state` like the search snapshot: it describes one visit, so a fresh
 * deep link or a shared URL carries none and the helper backs out to Summons.
 */

export interface SummonOrigin {
  /** The spell page's hash, e.g. `#/spells/summon-monster-iii`. */
  href: string;
  /** The spell's printed name, for the back link's label. */
  name: string;
}

const KEY = "lmSummonFrom";

export function originState(origin: SummonOrigin): Record<string, SummonOrigin> {
  return { [KEY]: origin };
}

/** The origin stored in a history state value, if it is well formed. */
export function readOrigin(state: unknown): SummonOrigin | null {
  if (typeof state !== "object" || state === null) return null;
  const raw = (state as Record<string, unknown>)[KEY];
  if (typeof raw !== "object" || raw === null) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.href !== "string" || !o.href.startsWith("#/")) return null;
  if (typeof o.name !== "string" || !o.name) return null;
  return { href: o.href, name: o.name };
}
