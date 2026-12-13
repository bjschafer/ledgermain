import { useCallback, useRef, useState, type MouseEvent } from "react";

import { EMPTY_FILTER, type SearchFilter } from "../model/search.js";
import { snapshotState, type SearchSnapshot } from "../model/searchHistory.js";
import { searchHref } from "../model/searchUrl.js";
import { navigateHash, parseHash, replaceHash, type Route } from "./useHashRoute.js";

export interface SearchState {
  filter: SearchFilter;
  /** Rewrites the search URL in place; a new filter starts a new search. */
  setFilter: (update: (current: SearchFilter) => SearchFilter) => void;
  /** Stores where the reader is on the page, on this history entry, if it is still the current search. */
  saveSnapshot: (snapshot: SearchSnapshot) => void;
  /** The hash of the last search the reader had open; where a return link goes. */
  returnHref: string;
  /** Click handler for return links: reopens the last search with its row and scroll, as a new entry. */
  returnToSearch: (event: MouseEvent<HTMLAnchorElement>) => void;
}

/**
 * The search is its URL: on the search route the filter is parsed from the
 * hash, and edits rewrite it in place. Held here only is the last search seen,
 * so a detail page's "Search" link can reopen it, and the last snapshot taken,
 * so that reopening can land on the same row.
 */
export function useSearchState(route: Route): SearchState {
  const [last, setLast] = useState(EMPTY_FILTER);
  const snapshot = useRef<SearchSnapshot | null>(null);

  const onSearch = route.kind === "search";
  const filter = onSearch ? route.filter : last;
  const href = searchHref(filter);
  if (onSearch && searchHref(last) !== href) setLast(route.filter);

  const setFilter = useCallback(
    (update: (current: SearchFilter) => SearchFilter) => {
      const next = update(filter);
      if (searchHref(next) !== href) replaceHash(searchHref(next));
    },
    [filter, href],
  );

  const saveSnapshot = useCallback((taken: SearchSnapshot) => {
    const current = parseHash(window.location.hash);
    if (current.kind !== "search" || searchHref(current.filter) !== taken.href) return;
    snapshot.current = taken;
    window.history.replaceState(snapshotState(taken), "");
  }, []);

  const returnToSearch = useCallback(
    (event: MouseEvent<HTMLAnchorElement>) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (parseHash(window.location.hash).kind === "search") return;
      event.preventDefault();
      const remembered = snapshot.current?.href === href ? snapshot.current : null;
      navigateHash(href, remembered && snapshotState(remembered));
    },
    [href],
  );

  return { filter, setFilter, saveSnapshot, returnHref: href, returnToSearch };
}
