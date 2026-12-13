import { useEffect, useLayoutEffect, useRef } from "react";

import type { SearchSnapshot } from "../model/searchHistory.js";

/** Links the page can return to carry `data-restore="<identity>"`. */
const ROW = "[data-restore]";

function rows(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(ROW)];
}

/** The row to anchor on: the one just activated or focused, else the first with any part on screen. */
function anchorRow(preferred: Element | null): { row: HTMLElement | null; focus: boolean } {
  const focused = document.activeElement?.closest<HTMLElement>(ROW) ?? null;
  const chosen = preferred?.closest<HTMLElement>(ROW) ?? focused;
  if (chosen) return { row: chosen, focus: true };
  return { row: rows().find((el) => el.getBoundingClientRect().bottom > 0) ?? null, focus: false };
}

/** Put the page back as `snapshot` found it; a row that no longer exists falls back to the raw scroll offset. */
function restore(snapshot: SearchSnapshot): void {
  const row =
    snapshot.row === null ? undefined : rows().find((el) => el.dataset.restore === snapshot.row);
  if (row) {
    window.scrollTo(0, window.scrollY + row.getBoundingClientRect().top - snapshot.rowTop);
    if (snapshot.focus) row.focus({ preventScroll: true });
  } else {
    window.scrollTo(0, snapshot.scrollY);
  }
}

/**
 * Keeps the search page's return snapshot current and applies one on arrival.
 * A snapshot is taken when the reader scrolls (debounced), raises the limit,
 * or follows any link, so every way off the page leaves one behind. It is
 * applied once, before paint, on mount, so a newer search the reader then
 * types is never overridden and nothing here opens the keyboard.
 */
export function useSearchRestore({
  arrival,
  href,
  limit,
  save,
}: {
  /** The snapshot this entry already had on arrival (a return), or `null` for a new search. */
  arrival: SearchSnapshot | null;
  href: string;
  limit: number;
  save: (snapshot: SearchSnapshot) => void;
}): void {
  const latest = useRef({ href, limit, save });
  latest.current = { href, limit, save };

  useLayoutEffect(() => {
    if (arrival) restore(arrival);
  }, [arrival]);

  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const capture = (preferred: Element | null) => {
    clearTimeout(timer.current);
    const { row, focus } = anchorRow(preferred);
    const current = latest.current;
    current.save({
      href: current.href,
      limit: current.limit,
      row: row?.dataset.restore ?? null,
      rowTop: row?.getBoundingClientRect().top ?? 0,
      focus,
      scrollY: window.scrollY,
    });
  };

  useEffect(() => {
    const onScroll = () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => capture(null), 120);
    };
    const onClick = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const link = target?.closest("a");
      if (link) capture(link);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("click", onClick, true);
    return () => {
      clearTimeout(timer.current);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("click", onClick, true);
    };
  }, []);

  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    capture(null);
  }, [limit]);
}
