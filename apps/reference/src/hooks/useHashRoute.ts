/**
 * Hash routing. The URL carries everything a link should reproduce; where the
 * reader came from lives in `history.state`, private to the browsing session:
 * the search page's return snapshot (`model/searchHistory.ts`) and the spell
 * page a summon visit was opened from (`model/summonOrigin.ts`).
 *
 * The summon route is a stable deep-link contract for external callers (the
 * character sheet will eventually link a cast of Summon Monster straight into a
 * preselected view): `#/summon/<sm|sna>/<1-9>?feats=a,b&template=t&creature=id&evo=x,y`.
 * Every piece of helper state lives in the URL, unknown query params and
 * unknown slugs are ignored, and existing param names never change meaning —
 * additions only.
 *
 * The search route's query string is the search itself (`model/searchUrl.ts`
 * lists the parameters, `#/?q=fire&c=spells&level=3`); it is rewritten with
 * `replaceHash` as the reader types, so Back leaves the page, not each keystroke.
 *
 * A detail route may carry `?s=<section>`, the `data-section` id of a rules
 * page's heading or paragraph to scroll to: the deep link a search hit on
 * "Use a Scroll" opens. An unknown section just opens the page at the top.
 * A spell's route may carry `cl=<1-40>`, the caster level its range, duration
 * and damage open scaled to (the sheet's link passes the casting class's);
 * anything else there is ignored.
 *
 * `#/saved` is the device-local favorites and recents page; `#/saved/<id>`
 * opens one named collection, so that shape must not fall back to search.
 * The print route (`#/print/<collection>/<id>`, or `#/print/summon/...`) is
 * built from the same ids and opens the paper view for one entry. It is not
 * part of the external deep-link contract; its shapes only have to stay
 * readable, not permanent.
 */

import { useEffect, useRef, useState } from "react";

import { isCollectionId, type CollectionId } from "../shared/collections.js";
import { parseCasterLevelParam } from "../model/casterLevel.js";
import { isCardSize, type CardSize, type PrintTarget } from "../model/printPlan.js";
import { clearPrintReturnUnless } from "../model/printReturn.js";
import { EMPTY_FILTER, type SearchFilter } from "../model/search.js";
import { parseSearchQuery } from "../model/searchUrl.js";

export interface SummonRouteParams {
  /** Feat slugs, comma-separated in the URL ("augment-summoning"). Unknown slugs ignored. */
  feats: string[];
  /** Template key applied to the summoned creature ("celestial"). */
  template?: string;
  /** Selected creature: a monsters.json id. */
  creature?: string;
  /** Caster level, for the duration line (1 round/level). */
  cl?: number;
  /** Evolved Summoned Monster picks: 1-point evolution slugs, comma-separated in the URL. Unknown slugs ignored. */
  evo: string[];
}

export type Route =
  | { kind: "search"; filter: SearchFilter }
  | { kind: "rules" }
  | { kind: "whats-new" }
  | { kind: "saved"; collectionId?: string }
  | { kind: "detail"; collection: CollectionId; id: string; section?: string; cl?: number }
  | { kind: "summon"; spell?: "sm" | "sna"; level?: number; params: SummonRouteParams }
  | { kind: "print"; ref: PrintTarget; card?: CardSize };

const SEARCH: Route = { kind: "search", filter: EMPTY_FILTER };

/** `decodeURIComponent` that keeps a malformed escape as typed instead of throwing. */
function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

function parseSummonParams(query: string): SummonRouteParams {
  const search = new URLSearchParams(query);
  const feats = (search.get("feats") ?? "").split(",").filter(Boolean);
  const template = search.get("template") ?? undefined;
  const creature = search.get("creature") ?? undefined;
  const cl = parseCasterLevelParam(search.get("cl"));
  const evo = (search.get("evo") ?? "").split(",").filter(Boolean);
  return { feats, template, creature, cl, evo };
}

/**
 * `#/print/<collection>/<id>` and `#/print/summon/<sm|sna>/<level>?creature=…`
 * both leave `#/print/collection/<id>` free for a saved selection. Junk falls
 * through to the search page like any other unknown route.
 */
function parsePrintRoute(
  second: string | undefined,
  third: string | undefined,
  fourth: string | undefined,
  query: URLSearchParams,
): Extract<Route, { kind: "print" }> | null {
  const size = query.get("size");
  const card = isCardSize(size) ? size : undefined;

  if (second === "collection" && third && fourth === undefined) {
    return { kind: "print", ref: { kind: "collection", id: safeDecode(third) }, card };
  }

  if (second === "summon") {
    const spell = third === "sm" || third === "sna" ? third : undefined;
    const level = fourth ? Number.parseInt(fourth, 10) : undefined;
    if (!spell) return null;
    if (level === undefined || !Number.isInteger(level) || level < 1 || level > 9) return null;
    const params = parseSummonParams(query.toString());
    return {
      kind: "print",
      ref: { kind: "summon", spell, level, ...params },
      card,
    };
  }

  if (second && isCollectionId(second) && third) {
    const section = query.get("s") || undefined;
    const cl = parseCasterLevelParam(query.get("cl"));
    return {
      kind: "print",
      ref: { kind: "entry", collection: second, id: safeDecode(third), section, cl },
      card,
    };
  }

  return null;
}

export function parseHash(hash: string): Route {
  const stripped = hash.replace(/^#\/?/, "");
  const queryAt = stripped.indexOf("?");
  const path = queryAt === -1 ? stripped : stripped.slice(0, queryAt);
  const query = queryAt === -1 ? "" : stripped.slice(queryAt + 1);
  if (!path) return { kind: "search", filter: parseSearchQuery(query) };
  const [head, second, third, fourth] = path.split("/");
  if (head === "print") {
    return parsePrintRoute(second, third, fourth, new URLSearchParams(query)) ?? SEARCH;
  }
  if (head === "summon") {
    const spell = second === "sm" || second === "sna" ? second : undefined;
    const level = third ? Number.parseInt(third, 10) : undefined;
    return {
      kind: "summon",
      spell,
      level:
        level !== undefined && Number.isInteger(level) && level >= 1 && level <= 9
          ? level
          : undefined,
      params: parseSummonParams(query),
    };
  }
  if (head === "rules" && !second) return { kind: "rules" };
  if (head === "whats-new" && !second) return { kind: "whats-new" };
  if (head === "saved" && !third) {
    return second ? { kind: "saved", collectionId: safeDecode(second) } : { kind: "saved" };
  }
  if (head && second && isCollectionId(head)) {
    const params = new URLSearchParams(query);
    const section = params.get("s") || undefined;
    // Only a spell page has a caster level to open at.
    const cl = head === "spells" ? parseCasterLevelParam(params.get("cl")) : undefined;
    return { kind: "detail", collection: head, id: safeDecode(second), section, cl };
  }
  return SEARCH;
}

export function detailHref(collection: CollectionId, id: string, section?: string): string {
  const path = `#/${collection}/${encodeURIComponent(id)}`;
  return section ? `${path}?s=${encodeURIComponent(section)}` : path;
}

export function summonHref(
  spell?: "sm" | "sna",
  level?: number,
  params?: Partial<SummonRouteParams>,
): string {
  let path = "#/summon";
  if (spell) path += `/${spell}`;
  if (spell && level) path += `/${level}`;
  const search = new URLSearchParams();
  if (params?.feats?.length) search.set("feats", params.feats.join(","));
  if (params?.template) search.set("template", params.template);
  if (params?.creature) search.set("creature", params.creature);
  if (params?.cl) search.set("cl", String(params.cl));
  if (params?.evo?.length) search.set("evo", params.evo.join(","));
  const query = search.toString();
  if (query) return `${path}?${query}`;
  // A level route with no query seeds feats from this device's memory, so a
  // caller that states its feats, even none, keeps an explicit empty list.
  return spell && level && params?.feats ? `${path}?feats=` : path;
}

/** Fired after `replaceHash` rewrites the URL, which raises no browser event of its own. */
const ROUTE_REPLACED = "lm:route-replaced";

/**
 * Rewrite the current entry's URL without adding a history entry. `state`
 * defaults to dropping it; a view that rewrites its own URL (the print card
 * size) passes the current state so a reload keeps its return target.
 */
export function replaceHash(hash: string, state: unknown = null): void {
  window.history.replaceState(state, "", hash);
  window.dispatchEvent(new Event(ROUTE_REPLACED));
}

/** The print route for `ref`, with `card` only when the reader picked one. */
export function printHref(ref: PrintTarget, card?: CardSize): string {
  const search = new URLSearchParams();
  let path: string;
  if (ref.kind === "collection") {
    path = `#/print/collection/${encodeURIComponent(ref.id)}`;
  } else if (ref.kind === "entry") {
    path = `#/print/${ref.collection}/${encodeURIComponent(ref.id)}`;
    if (ref.section) search.set("s", ref.section);
    if (ref.cl !== undefined) search.set("cl", String(ref.cl));
  } else {
    path = `#/print/summon/${ref.spell}/${ref.level}`;
    if (ref.feats.length > 0) search.set("feats", ref.feats.join(","));
    if (ref.template) search.set("template", ref.template);
    if (ref.creature) search.set("creature", ref.creature);
    if (ref.cl !== undefined) search.set("cl", String(ref.cl));
    if (ref.evo.length > 0) search.set("evo", ref.evo.join(","));
  }
  if (card) search.set("size", card);
  const query = search.toString();
  return query ? `${path}?${query}` : path;
}

/** Push a new entry for `hash` carrying `state`. Callers must pass a hash that differs from the current one. */
export function navigateHash(hash: string, state: unknown): void {
  window.location.hash = hash;
  // The hashchange listener runs after this returns, so it already sees `state`.
  window.history.replaceState(state, "");
}

/** A left click with no modifier: one that should navigate in place, not open a new tab. */
export function isPlainClick(event: {
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/** The hash without its query; the empty hash and `#` are the search root, same as `#/`. */
function pathOf(hash: string): string {
  const path = hash.split("?")[0] ?? "";
  return path === "" || path === "#" ? "#/" : path;
}

export interface HashRoute {
  route: Route;
  /** Changes on every navigation (link, Back, Forward, typed URL) but not on `replaceHash`. */
  navigation: number;
  /** `history.state` of the current entry, as `navigateHash` set it. */
  historyState: unknown;
}

export function useHashRoute(): HashRoute {
  const [state, setState] = useState(() => ({
    route: parseHash(window.location.hash),
    navigation: 0,
    historyState: window.history.state as unknown,
  }));
  const lastPath = useRef(pathOf(window.location.hash));

  useEffect(() => {
    // The search page puts its own scroll back; the browser's competing restore would land first and wrong.
    window.history.scrollRestoration = "manual";
    const update = (navigated: boolean) => {
      const route = parseHash(window.location.hash);
      setState((prev) => ({
        route,
        navigation: prev.navigation + (navigated ? 1 : 0),
        historyState: window.history.state,
      }));
      // A print return is consumed by the origin page after its entry loads;
      // anywhere else means the reader moved on, so the marker is stale.
      if (route.kind !== "print") clearPrintReturnUnless(window.location.hash);
      // Query-only changes (a feat toggle rewriting the summon URL) keep the
      // scroll position; only a path change is a navigation.
      const path = pathOf(window.location.hash);
      if (path !== lastPath.current) window.scrollTo(0, 0);
      lastPath.current = path;
    };
    const onHashChange = () => update(true);
    const onReplaced = () => update(false);
    window.addEventListener("hashchange", onHashChange);
    window.addEventListener(ROUTE_REPLACED, onReplaced);
    return () => {
      window.removeEventListener("hashchange", onHashChange);
      window.removeEventListener(ROUTE_REPLACED, onReplaced);
    };
  }, []);

  return state;
}
