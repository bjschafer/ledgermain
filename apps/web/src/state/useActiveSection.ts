import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

import { NARROW_LAYOUT_QUERY, useMediaQuery } from "./useMediaQuery.js";
import { expandPanelsIn } from "./panelExpand.js";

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
 * The active section is the one whose top most recently passed that line, in
 * whichever column it sits. A tapped section stays active while it is still on
 * the line (a neighbor in the other column may share it) and at the end of the
 * page, where a short section can never reach the line.
 */

const SCROLL_OFFSET_VAR = "--section-scroll-offset";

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
      const line = obscuredTop(nav, narrow) + GAP_PX;
      if (pinned.current && !jumping.current && !end) {
        const top = document.getElementById(pinned.current)?.getBoundingClientRect().top;
        if (top === undefined || Math.abs(top - line) > TOLERANCE_PX) pinned.current = null;
      }
      let next: string;
      if (pinned.current && idList.includes(pinned.current)) {
        next = pinned.current;
      } else {
        // At the end of the page nothing below the line can still come up to it.
        const limit = end ? Infinity : line + TOLERANCE_PX;
        next = idList[0]!;
        let nearest = -Infinity;
        for (const id of idList) {
          const top = document.getElementById(id)?.getBoundingClientRect().top;
          if (top === undefined || top > limit || top <= nearest) continue;
          nearest = top;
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
      armSettle();
    };
    // A smooth scroll aims at where the target was when it started; panels
    // above it that grew in the meantime leave it short of the line.
    let lastCorrectionY = -1;
    const armSettle = () => {
      settle = window.setTimeout(() => {
        if (!jumping.current) {
          schedule();
          return;
        }
        const el = pinned.current ? document.getElementById(pinned.current) : null;
        const delta = el ? el.getBoundingClientRect().top - (obscuredTop(nav, narrow) + GAP_PX) : 0;
        // Short at the very end of the page is as close as the section can get.
        if (!el || Math.abs(delta) <= TOLERANCE_PX || (delta > 0 && atPageEnd())) {
          jumping.current = false;
        } else {
          // A load-induced gap in the scroll event stream is indistinguishable
          // from the scroll being over, so correct toward the line and keep
          // watching; a correction that cannot move the page ends the jump.
          window.scrollBy({ top: delta, behavior: "auto" });
          if (window.scrollY !== lastCorrectionY) {
            lastCorrectionY = window.scrollY;
            armSettle();
          } else {
            jumping.current = false;
          }
        }
        schedule();
      }, SETTLE_MS);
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

  const jumpTo = useCallback(
    (id: string) => {
      const el = document.getElementById(id);
      if (!el) return;
      // A jump to a collapsed panel lands on its closed header; open it
      // before scrolling so the reader sees what they asked for.
      expandPanelsIn(id);
      pinned.current = id;
      jumping.current = true;
      setActive(id);
      // Instant: a smooth scroll can stall before its first scroll event and
      // cannot be cancelled once a settle correction fires alongside it, so
      // under load the two compound and the jump overshoots. A snap lands.
      el.scrollIntoView({ behavior: "auto", block: "start" });
      // A jump to where the page already is fires no scroll event to end it.
      const nav = navRef.current;
      const line = nav ? obscuredTop(nav, narrow) + GAP_PX : 0;
      if (Math.abs(el.getBoundingClientRect().top - line) <= TOLERANCE_PX) wake.current();
    },
    [navRef, narrow],
  );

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
  // Where the rail scroll our own reveal is headed, so its events are not
  // misread as the reader panning; arrival ends ownership.
  const own = useRef<{ left: number; top: number } | null>(null);
  // Set while the latest reveal was suppressed as a possible manual pan; the
  // pending retry clears it if the chip turns out to need showing after all.
  const retry = useRef<number | undefined>(undefined);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const manual = () => {
      own.current = null;
      lastManual.current = performance.now();
    };
    const onScroll = () => {
      const target = own.current;
      // An unowned rail scroll is the reader panning (or our own event
      // arriving so late that owning it is indistinguishable); either way
      // the reader is in control of the rail for now.
      own.current = null;
      if (target) return;
      lastManual.current = performance.now();
    };
    nav.addEventListener("wheel", manual, { passive: true });
    nav.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      nav.removeEventListener("wheel", manual);
      nav.removeEventListener("scroll", onScroll);
      window.clearTimeout(retry.current);
    };
  }, [navRef]);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav || !active) return;
    const show = () => {
      const chip = nav.querySelector<HTMLElement>('[aria-current="true"]');
      if (!chip) return false;
      const n = nav.getBoundingClientRect();
      const c = chip.getBoundingClientRect();
      const pad = 8;
      // The narrow chip row fades its right edge (`.build-nav`'s `--rail-fade`);
      // a chip revealed under that fade would be half transparent.
      const fade = parseFloat(getComputedStyle(nav).getPropertyValue("--rail-fade")) || 0;
      const shift = (lo: number, hi: number, cLo: number, cHi: number) =>
        cLo < lo + pad ? cLo - lo - pad : cHi > hi - pad ? cHi - hi + pad : 0;
      // A control pinned to the rail's start (the Sections button) covers the chips scrolled under it.
      const lead = nav.querySelector<HTMLElement>("[data-nav-lead]")?.offsetWidth ?? 0;
      const left =
        nav.scrollWidth > nav.clientWidth
          ? shift(n.left + lead, n.right - fade, c.left, c.right)
          : 0;
      const top = nav.scrollHeight > nav.clientHeight ? shift(n.top, n.bottom, c.top, c.bottom) : 0;
      if (!left && !top) return false;
      if (performance.now() - lastManual.current < MANUAL_RAIL_MS) {
        // A reveal that ran into the manual window is retried once the window
        // closes, so a misclassified scroll event cannot strand the chip.
        window.clearTimeout(retry.current);
        retry.current = window.setTimeout(() => {
          retry.current = undefined;
          show();
        }, MANUAL_RAIL_MS);
        return false;
      }
      // Instant, never gliding: a rail that moves under a pointer lands the
      // tap on the wrong chip.
      own.current = { left: nav.scrollLeft + left, top: nav.scrollTop + top };
      nav.scrollBy({ left, top, behavior: "auto" });
      return true;
    };
    show();
  }, [navRef, active]);
}
