import { useEffect, useRef, type RefObject } from "react";

import type { SummonCreatureStatus } from "../model/summonView.js";

/** Smooth unless the reader asked the OS for reduced motion. */
function scrollBehavior(): ScrollBehavior {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}

const MODIFIER_KEYS = new Set(["Shift", "Control", "Alt", "Meta", "Enter"]);

/**
 * Bring a freshly selected creature's panel to the top of the viewport and,
 * once it has loaded, move focus to its heading. The panel is keyed by
 * creature, so a stale selection unmounts and its pending jump never runs.
 * The reader's own wheel, touch or key input while the creature loads takes
 * over: the page then stays where they put it.
 *
 * The first scroll lands on the loading panel so the reader sees something
 * happen; the second re-aligns after the content fills in, since a page that
 * was short when the first one ran clamped it.
 */
export function useRevealCreature(
  reveal: boolean,
  status: SummonCreatureStatus,
  panelRef: RefObject<HTMLElement | null>,
  headingRef: RefObject<HTMLElement | null>,
): void {
  const takenOver = useRef(false);

  useEffect(() => {
    if (!reveal) return;
    const stop = () => {
      takenOver.current = true;
    };
    const onKey = (event: KeyboardEvent) => {
      if (!MODIFIER_KEYS.has(event.key)) stop();
    };
    window.addEventListener("wheel", stop, { passive: true });
    window.addEventListener("touchstart", stop, { passive: true });
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchstart", stop);
      window.removeEventListener("keydown", onKey);
    };
  }, [reveal]);

  useEffect(() => {
    if (!reveal || takenOver.current) return;
    panelRef.current?.scrollIntoView({ block: "start", behavior: scrollBehavior() });
    if (status !== "loading") headingRef.current?.focus({ preventScroll: true });
  }, [reveal, status, panelRef, headingRef]);
}

/**
 * After Change creature (or Back), put the reader on the row they chose from:
 * scrolled into view only if it is off screen, with focus on it so the
 * keyboard continues from the list. A row inside a folded tier is skipped.
 */
export function focusListRow(creatureId: string): void {
  const rows = document.querySelectorAll<HTMLElement>(".summon-page [data-creature]");
  const row = Array.from(rows).find(
    (el) => el.dataset.creature === creatureId && el.getClientRects().length > 0,
  );
  if (!row) return;
  const box = row.getBoundingClientRect();
  if (box.top < 0 || box.bottom > window.innerHeight) {
    row.scrollIntoView({ block: "center", behavior: scrollBehavior() });
  }
  row.focus({ preventScroll: true });
}
