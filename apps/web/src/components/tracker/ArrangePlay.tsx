import { useEffect, useRef, type PointerEvent } from "react";

import { ChevronUpIcon, GripIcon, SwapIcon } from "../icons.js";

/** What a tile's buttons do to its panel. */
export type ArrangeMove = "up" | "down" | "column";

/**
 * Stands in for a panel while Play is being arranged. The panel stays mounted
 * and hidden behind it, so a half-typed amount is still there afterwards,
 * unless the panel changes zone: that mounts it afresh.
 */
export function ArrangeTile({
  label,
  onPointerDown,
  onMove,
}: {
  label: string;
  onPointerDown: (e: PointerEvent<HTMLElement>) => void;
  onMove: (move: ArrangeMove) => void;
}) {
  return (
    <div className="arrange-tile" onPointerDown={onPointerDown}>
      <span className="arrange-handle">
        <GripIcon />
      </span>
      <span className="arrange-label">{label}</span>
      <button
        type="button"
        className="arrange-btn"
        data-arrange="column"
        aria-label={`Move ${label} to the other column`}
        title="Other column"
        onClick={() => onMove("column")}
      >
        <SwapIcon />
      </button>
      <button
        type="button"
        className="arrange-btn"
        data-arrange="up"
        aria-label={`Move ${label} up`}
        title="Up"
        onClick={() => onMove("up")}
      >
        <ChevronUpIcon />
      </button>
      <button
        type="button"
        className="arrange-btn"
        data-arrange="down"
        aria-label={`Move ${label} down`}
        title="Down"
        onClick={() => onMove("down")}
      >
        <ChevronUpIcon />
      </button>
    </div>
  );
}

/** Stays in view for as long as Play is being arranged, so the way out is never lost. */
export function ArrangeBar({
  status,
  canReset,
  onReset,
  onDone,
}: {
  /** The last move, read out for anyone who can't see the tile land. */
  status: string;
  canReset: boolean;
  onReset: () => void;
  onDone: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    ref.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div
      className="arrange-bar"
      role="region"
      aria-label="Arrange Play panels"
      tabIndex={-1}
      ref={ref}
    >
      <div className="arrange-bar-text">
        <strong>Arranging Play</strong>
        <span className="hint" role="status">
          {status || "Drag a panel, or use its arrows. Saved on this device as you go."}
        </span>
      </div>
      <button type="button" className="btn-ghost" disabled={!canReset} onClick={onReset}>
        Reset
      </button>
      <button type="button" className="btn-ghost arrange-done" onClick={onDone}>
        Done
      </button>
    </div>
  );
}
