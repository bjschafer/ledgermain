import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { NARROW_LAYOUT_QUERY, useMediaQuery } from "../state/useMediaQuery.js";

/** One destination in a section index: what the rail chip and the index row both draw. */
export interface IndexEntry {
  id: string;
  label: string;
  /** Step numeral printed before the label (Build). */
  step?: string;
  badge?: { count: number; tone: "gold" | "dim" | "warn"; title: string };
}

export interface IndexGroup {
  label: string;
  entries: IndexEntry[];
}

/** Gap between the sticky header's bottom edge and the list. */
const LIST_GAP_PX = 4;
/** Air kept below the list so it never touches the screen edge. */
const LIST_MARGIN_PX = 12;

function headerBottom(button: HTMLElement): number {
  const nav = button.closest("nav");
  const header = nav?.closest<HTMLElement>(".mobile-build-header") ?? nav;
  return Math.max(0, header?.getBoundingClientRect().bottom ?? 0);
}

/**
 * The narrow-layout "Sections" control: a button pinned to the start of the
 * chip rail that opens a grouped list of every destination, so the last chip
 * is one tap away instead of a swipe away. It lists the same entries the chips
 * show and jumps with the rail's own `jumpTo`.
 *
 * The list is portalled and fixed under the sticky header because the rail is
 * an overflow scroller that would clip anything anchored inside it.
 */
export function SectionIndex({
  groups,
  active,
  onJump,
}: {
  groups: readonly IndexGroup[];
  active: string;
  onJump: (id: string) => void;
}) {
  const narrow = useMediaQuery(NARROW_LAYOUT_QUERY);
  const [open, setOpen] = useState(false);
  const [top, setTop] = useState(0);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const count = groups.reduce((n, g) => n + g.entries.length, 0);

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) buttonRef.current?.focus({ preventScroll: true });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      if (buttonRef.current) setTop(headerBottom(buttonRef.current) + LIST_GAP_PX);
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, { passive: true });
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const list = listRef.current;
    const current = list?.querySelector<HTMLElement>('[aria-current="true"]');
    (current ?? list?.querySelector<HTMLElement>("button"))?.focus({ preventScroll: true });
    current?.scrollIntoView({ block: "center", behavior: "auto" });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close(true);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, close]);

  // Crossing back to the wide layout removes the control with the list open.
  useEffect(() => {
    if (!narrow) setOpen(false);
  }, [narrow]);

  if (!narrow || count === 0) return null;

  const onListKeyDown = (e: React.KeyboardEvent) => {
    const rows = [...(listRef.current?.querySelectorAll<HTMLElement>("button") ?? [])];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    let next: number | null = null;
    if (e.key === "ArrowDown") next = (at + 1) % rows.length;
    else if (e.key === "ArrowUp") next = (at - 1 + rows.length) % rows.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = rows.length - 1;
    else if (e.key === "Tab") {
      // Keep Tab inside the open list; Escape or a choice leaves it.
      e.preventDefault();
      next = (at + (e.shiftKey ? -1 : 1) + rows.length) % rows.length;
    }
    if (next === null) return;
    e.preventDefault();
    rows[next]?.focus({ preventScroll: true });
  };

  const choose = (id: string) => {
    close(true);
    onJump(id);
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="section-index-toggle"
        data-nav-lead
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        Sections <span aria-hidden="true">▾</span>
      </button>
      {open
        ? createPortal(
            <div className="section-index-backdrop" role="presentation" onClick={() => close(true)}>
              <div
                id={listId}
                ref={listRef}
                className="section-index"
                role="group"
                aria-label="Sections"
                style={{
                  top,
                  maxHeight: `calc(100dvh - ${top}px - ${LIST_MARGIN_PX}px)`,
                }}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={onListKeyDown}
              >
                {groups.map((group) => (
                  <div key={group.label}>
                    {group.label ? (
                      <div className="section-index-heading">{group.label}</div>
                    ) : null}
                    {group.entries.map((entry) => (
                      <button
                        key={entry.id}
                        type="button"
                        className={`section-index-item${active === entry.id ? " active" : ""}`}
                        aria-current={active === entry.id ? "true" : undefined}
                        title={entry.badge ? entry.badge.title : entry.label}
                        onClick={() => choose(entry.id)}
                      >
                        {entry.step ? <span className="build-nav-step">{entry.step}</span> : null}
                        <span className="section-index-label">{entry.label}</span>
                        {entry.badge ? (
                          <>
                            <span className="section-index-hint">{entry.badge.title}</span>
                            <span
                              className={`build-nav-badge build-nav-badge--${entry.badge.tone}`}
                              aria-hidden="true"
                            >
                              {entry.badge.count}
                            </span>
                          </>
                        ) : null}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
