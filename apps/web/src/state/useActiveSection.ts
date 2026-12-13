import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

import { prefersReducedMotion } from "./motion.js";
import { NARROW_LAYOUT_QUERY, useMediaQuery } from "./useMediaQuery.js";

/**
 * Scroll-spy and jump alignment for the section rails (Play, Build, Settings).
 *
 * Both halves read one number: the bottom edge of whatever sticky chrome sits
 * over the page, plus a little air. It is measured from the live header, never
 * hard-coded, so a taller stat strip (text size, a wrapped round clock) or a
 * rotated phone moves the reading line and the jump alignment together.
 * The number is published as `--section-scroll-offset` on the root, which the
 * anchors' `scroll-margin-top` reads, so every `scrollIntoView` in the app
 * (rail taps, deep links, remembered position) lands on the same line.
 *
 * A section is active once its top has reached that line. Near the end of the
 * page a short section can never reach it, so a tapped section stays active
 * until the reader scrolls on their own.
 */

export const SCROLL_OFFSET_VAR = "--section-scroll-offset";

/** Air between the sticky chrome and a section's top edge. */
const GAP_PX = 12;
/** Sub-pixel slack for a section that a jump left a fraction short of the line. */
const TOLERANCE_PX = 2;
/** Scrolling is "over" after this long without a scroll event. */
const SETTLE_MS = 150;
/** Manual rail scrolling suppresses auto-reveal of the active chip for this long. */
const MANUAL_RAIL_MS = 1500;

function stickyHeader(nav: HTMLElement): HTMLElement | null {
  for (let el: HTMLElement | null = nav; el && el !== document.body; el = el.parentElement) {
    if (getComputedStyle(el).position === "sticky") return el;
  }
  return null;
}

/** Height of the sticky chrome covering the top of the page, 0 when the rail is a side column. */
function obscuredTop(nav: HTMLElement, narrow: boolean): number {
  if (!narrow) return 0;
  const header = stickyHeader(nav);
  if (!header) return 0;
  const top = parseFloat(getComputedStyle(header).top) || 0;
  return top + header.getBoundingClientRect().height;
}

function atPageEnd(): boolean {
  const root = document.documentElement;
  return window.scrollY > 0 && window.scrollY + window.innerHeight >= root.scrollHeight - 2;
}

export interface ActiveSection {
  /** Id of the section at the reading line, `""` while there are none. */
  active: string;
  /** Scroll to a section's top edge and make it the active one. */
  jumpTo: (id: string) => void;
}

/**
 * @param navRef  the rail element; the sticky header is found from it, and its
 *                `[aria-current="true"]` chip is kept in view.
 * @param ids     section element ids in document order.
 */
export function useActiveSection(
  navRef: RefObject<HTMLElement | null>,
  ids: readonly string[],
): ActiveSection {
  const narrow = useMediaQuery(NARROW_LAYOUT_QUERY);
  const idKey = ids.join("|");
  const [active, setActive] = useState("");
  const pinned = useRef<string | null>(null);
  const jumping = useRef(false);
  const wake = useRef<() => void>(() => {});

  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const root = document.documentElement;
    const publish = () =>
      root.style.setProperty(SCROLL_OFFSET_VAR, `${obscuredTop(nav, narrow) + GAP_PX}px`);
    publish();
    const header = stickyHeader(nav);
    const observer = new ResizeObserver(publish);
    observer.observe(nav);
    if (header && header !== nav) observer.observe(header);
    window.addEventListener("resize", publish);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", publish);
      root.style.removeProperty(SCROLL_OFFSET_VAR);
    };
  }, [navRef, narrow]);

  useLayoutEffect(() => {
    const nav = navRef.current;
    const idList = idKey ? idKey.split("|") : [];
    if (!nav || idList.length === 0) {
      setActive("");
      return;
    }

    const compute = () => {
      const end = atPageEnd();
      // A pin only outlives its jump while the page is stuck at the end.
      if (pinned.current && !jumping.current && !end) pinned.current = null;
      let next: string;
      if (pinned.current && idList.includes(pinned.current)) {
        next = pinned.current;
      } else if (end) {
        next = idList[idList.length - 1]!;
      } else {
        const line = obscuredTop(nav, narrow) + GAP_PX + TOLERANCE_PX;
        next = idList[0]!;
        for (const id of idList) {
          const el = document.getElementById(id);
          if (!el) continue;
          if (el.getBoundingClientRect().top > line) break;
          next = id;
        }
      }
      setActive(next);
    };

    let frame = 0;
    let settle: number | undefined;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        compute();
      });
    };
    const onScroll = () => {
      schedule();
      window.clearTimeout(settle);
      settle = window.setTimeout(() => {
        if (jumping.current) realign();
        jumping.current = false;
        schedule();
      }, SETTLE_MS);
    };
    // A smooth scroll aims at where the target was when it started; panels
    // above it that grew in the meantime leave it short of the line.
    const realign = () => {
      const el = pinned.current ? document.getElementById(pinned.current) : null;
      if (!el) return;
      const delta = el.getBoundingClientRect().top - (obscuredTop(nav, narrow) + GAP_PX);
      if (Math.abs(delta) <= TOLERANCE_PX || (delta > 0 && atPageEnd())) return;
      window.scrollBy({ top: delta, behavior: "auto" });
    };
    // The reader taking over mid-jump cancels it; never drag them back.
    const abandon = () => {
      if (!jumping.current) return;
      jumping.current = false;
      pinned.current = null;
    };
    wake.current = onScroll;

    compute();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", schedule);
    const takeover = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    for (const type of takeover) window.addEventListener(type, abandon, { passive: true });
    // Content height changes (a panel appearing, text size) without a scroll event.
    const observer = new ResizeObserver(schedule);
    observer.observe(document.documentElement);
    const header = stickyHeader(nav);
    if (header) observer.observe(header);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", schedule);
      for (const type of takeover) window.removeEventListener(type, abandon);
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.clearTimeout(settle);
    };
  }, [navRef, idKey, narrow]);

  const jumpTo = useCallback((id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    pinned.current = id;
    jumping.current = true;
    setActive(id);
    el.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
    // A jump to where the page already is fires no scroll event to end it.
    wake.current();
  }, []);

  useRevealActiveChip(navRef, active);

  return { active, jumpTo };
}

/**
 * Keep the active chip inside the rail's own scroll area by scrolling the
 * rail, never the page and never focus. Skipped while the reader is panning
 * the rail by hand.
 */
function useRevealActiveChip(navRef: RefObject<HTMLElement | null>, active: string) {
  const lastManual = useRef(-Infinity);
  const ownScrollUntil = useRef(0);
  const revealed = useRef(false);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const manual = () => {
      lastManual.current = performance.now();
    };
    const onScroll = () => {
      if (performance.now() > ownScrollUntil.current) manual();
    };
    nav.addEventListener("wheel", manual, { passive: true });
    nav.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      nav.removeEventListener("wheel", manual);
      nav.removeEventListener("scroll", onScroll);
    };
  }, [navRef]);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav || !active) return;
    const chip = nav.querySelector<HTMLElement>('[aria-current="true"]');
    if (!chip) return;
    const first = !revealed.current;
    revealed.current = true;
    if (performance.now() - lastManual.current < MANUAL_RAIL_MS) return;

    const n = nav.getBoundingClientRect();
    const c = chip.getBoundingClientRect();
    const pad = 8;
    const shift = (lo: number, hi: number, cLo: number, cHi: number) =>
      cLo < lo + pad ? cLo - lo - pad : cHi > hi - pad ? cHi - hi + pad : 0;
    // A control pinned to the rail's start (the Sections button) covers the chips scrolled under it.
    const lead = nav.querySelector<HTMLElement>("[data-nav-lead]")?.offsetWidth ?? 0;
    const left =
      nav.scrollWidth > nav.clientWidth ? shift(n.left + lead, n.right, c.left, c.right) : 0;
    const top = nav.scrollHeight > nav.clientHeight ? shift(n.top, n.bottom, c.top, c.bottom) : 0;
    if (!left && !top) return;
    const smooth = !first && !prefersReducedMotion();
    ownScrollUntil.current = performance.now() + (smooth ? 600 : 100);
    nav.scrollBy({ left, top, behavior: smooth ? "smooth" : "auto" });
  }, [navRef, active]);
}
