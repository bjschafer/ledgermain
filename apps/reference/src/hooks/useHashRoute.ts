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
 *
 * `#/saved` is the device-local favorites and recents page; `#/saved/<id>` is
 * reserved for a named collection, so that shape must not fall back to search.
 */

import { useEffect, useRef, useState } from "react";

import { isCollectionId, type CollectionId } from "../shared/collections.js";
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
  | { kind: "detail"; collection: CollectionId; id: string; section?: string }
  | { kind: "summon"; spell?: "sm" | "sna"; level?: number; params: SummonRouteParams };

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
  const clRaw = Number.parseInt(search.get("cl") ?? "", 10);
  const cl = Number.isInteger(clRaw) && clRaw >= 1 && clRaw <= 40 ? clRaw : undefined;
  const evo = (search.get("evo") ?? "").split(",").filter(Boolean);
  return { feats, template, creature, cl, evo };
}

export function parseHash(hash: string): Route {
  const stripped = hash.replace(/^#\/?/, "");
  const queryAt = stripped.indexOf("?");
  const path = queryAt === -1 ? stripped : stripped.slice(0, queryAt);
  const query = queryAt === -1 ? "" : stripped.slice(queryAt + 1);
  if (!path) return { kind: "search", filter: parseSearchQuery(query) };
  const [head, second, third] = path.split("/");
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
    const section = new URLSearchParams(query).get("s") || undefined;
    return { kind: "detail", collection: head, id: safeDecode(second), section };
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
  return query ? `${path}?${query}` : path;
}

/** Fired after `replaceHash` rewrites the URL, which raises no browser event of its own. */
const ROUTE_REPLACED = "lm:route-replaced";

/** Rewrite the current entry's URL (and drop its history state) without adding a history entry. */
export function replaceHash(hash: string): void {
  window.history.replaceState(null, "", hash);
  window.dispatchEvent(new Event(ROUTE_REPLACED));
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
      setState((prev) => ({
        route: parseHash(window.location.hash),
        navigation: prev.navigation + (navigated ? 1 : 0),
        historyState: window.history.state,
      }));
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
