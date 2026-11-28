import { useState, type Dispatch, type SetStateAction } from "react";

import { EMPTY_FILTER, RESULT_PAGE, type SearchFilter } from "../model/search.js";

export interface SearchState {
  filter: SearchFilter;
  setFilter: Dispatch<SetStateAction<SearchFilter>>;
  /** How many results to render. */
  limit: number;
  showMore: () => void;
}

/**
 * Held above the search page so a reader who opens a result and comes back
 * finds the same filter and the same rows. The limit belongs to the filter it
 * was raised under: any filter change (a new object) drops back to one page.
 */
export function useSearchState(): SearchState {
  const [filter, setFilter] = useState(EMPTY_FILTER);
  const [shown, setShown] = useState({ filter, limit: RESULT_PAGE });
  const limit = shown.filter === filter ? shown.limit : RESULT_PAGE;
  return {
    filter,
    setFilter,
    limit,
    showMore: () => setShown({ filter, limit: limit + RESULT_PAGE }),
  };
}
