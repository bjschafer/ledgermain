import type { KeyboardEvent, ReactNode } from "react";
import { useEffect, useId, useRef, useState } from "react";

import { NARROW_LAYOUT_QUERY, useMediaQuery } from "../state/useMediaQuery.js";

export type PickerPane = "browse" | "chosen";

export interface PickerPanesState {
  /** True when the two panes collapse into one switched by the Browse/Chosen tabs. */
  narrow: boolean;
  pane: PickerPane;
  setPane: (pane: PickerPane) => void;
}

/** Which pane a narrow picker shows; owned by the picker so its empty states can switch it. */
export function usePickerPanes(): PickerPanesState {
  const narrow = useMediaQuery(NARROW_LAYOUT_QUERY);
  const [pane, setPane] = useState<PickerPane>("browse");
  return { narrow, pane, setPane };
}

/**
 * The catalog/selection split shared by the full-screen pickers: side by side
 * when wide, one pane at a time behind Browse / Chosen (n) tabs when narrow.
 * Both panes stay mounted either way (the inactive one is only hidden), so
 * scroll position, expanded rows and open editors survive a switch or a
 * rotation. Omit `chosen` for a read-only browser: one pane, no tabs.
 */
export function PickerPanes({
  state,
  chosenCount,
  browseLabel,
  chosenLabel,
  browse,
  chosen,
}: {
  state: PickerPanesState;
  chosenCount: number;
  /** Accessible names of the two panes while they are shown side by side. */
  browseLabel: string;
  chosenLabel: string;
  browse: ReactNode;
  chosen?: ReactNode;
}) {
  const { narrow, pane, setPane } = state;
  const uid = useId();
  const browseTab = `${uid}-browse-tab`;
  const chosenTab = `${uid}-chosen-tab`;
  const browseId = `${uid}-browse`;
  const chosenId = `${uid}-chosen`;
  const tabRefs = useRef<Record<PickerPane, HTMLButtonElement | null>>({
    browse: null,
    chosen: null,
  });
  const chosenPaneRef = useRef<HTMLElement>(null);
  const hasChosen = chosen !== undefined;
  const tabbed = narrow && hasChosen;

  // Removing a row from the chosen list unmounts the button that had focus;
  // park focus on the pane instead of dropping it to <body>.
  const previousCount = useRef(chosenCount);
  useEffect(() => {
    const dropped = chosenCount < previousCount.current;
    previousCount.current = chosenCount;
    const active = document.activeElement;
    if (dropped && (!active || active === document.body)) chosenPaneRef.current?.focus();
  }, [chosenCount]);

  const choose = (next: PickerPane) => {
    setPane(next);
    tabRefs.current[next]?.focus();
  };
  const onTabKeyDown = (e: KeyboardEvent) => {
    const other: PickerPane = pane === "browse" ? "chosen" : "browse";
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") choose(other);
    else if (e.key === "Home") choose("browse");
    else if (e.key === "End") choose("chosen");
    else return;
    e.preventDefault();
  };

  const tab = (id: PickerPane, label: string, panelId: string, tabId: string) => (
    <button
      type="button"
      role="tab"
      id={tabId}
      aria-selected={pane === id}
      aria-controls={panelId}
      tabIndex={pane === id ? 0 : -1}
      className={`pane-tab${pane === id ? " is-active" : ""}`}
      ref={(el) => {
        tabRefs.current[id] = el;
      }}
      onClick={() => setPane(id)}
      onKeyDown={onTabKeyDown}
    >
      {label}
    </button>
  );

  return (
    <>
      {tabbed ? (
        <div className="pane-tabs" role="tablist" aria-label="Show">
          {tab("browse", "Browse", browseId, browseTab)}
          {tab("chosen", `Chosen (${chosenCount})`, chosenId, chosenTab)}
        </div>
      ) : null}
      <div
        className={`spell-manager-panes${hasChosen ? "" : " is-single"}${tabbed ? " is-tabbed" : ""}`}
      >
        <section
          id={browseId}
          className={`spell-pane${tabbed && pane !== "browse" ? " is-inactive" : ""}`}
          {...(tabbed
            ? { role: "tabpanel", "aria-labelledby": browseTab }
            : { "aria-label": browseLabel })}
        >
          {browse}
        </section>
        {hasChosen ? (
          <section
            id={chosenId}
            ref={chosenPaneRef}
            tabIndex={-1}
            className={`spell-pane spell-pane--known${tabbed && pane !== "chosen" ? " is-inactive" : ""}`}
            {...(tabbed
              ? { role: "tabpanel", "aria-labelledby": chosenTab }
              : { "aria-label": chosenLabel })}
          >
            {chosen}
          </section>
        ) : null}
      </div>
    </>
  );
}
