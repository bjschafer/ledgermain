import { useEffect, useLayoutEffect, useRef } from "react";

import type { ListSnapshot, SearchSnapshot } from "../model/searchHistory.js";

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
function restore(snapshot: ListSnapshot): void {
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
 * Keeps a list page's return snapshot current and applies one on arrival.
 * A snapshot is taken when the reader scrolls (debounced), changes `watch`,
 * or follows any link, so every way off the page leaves one behind. It is
 * applied once, before paint, on mount, so a newer view the reader then
 * opens is never overridden.
 */
export function useListRestore({
  arrival,
  href,
  save,
  watch,
}: {
  /** The snapshot this entry already had on arrival (a return), or `null` for a new visit. */
  arrival: ListSnapshot | null;
  href: string;
  save: (snapshot: ListSnapshot) => void;
  /** Re-capture when this value changes; the search's row limit uses it. */
  watch?: unknown;
}): void {
  const latest = useRef({ href, save });
  latest.current = { href, save };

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
  }, [watch]);
}

/** The search page's restore: a list snapshot plus how many rows it had shown. */
export function useSearchRestore({
  arrival,
  href,
  limit,
  save,
}: {
  arrival: SearchSnapshot | null;
  href: string;
  limit: number;
  save: (snapshot: SearchSnapshot) => void;
}): void {
  useListRestore({
    arrival,
    href,
    save: (snapshot) => save({ ...snapshot, limit }),
    watch: limit,
  });
}
