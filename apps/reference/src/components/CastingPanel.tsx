import { useEffect, useRef, useState } from "react";

import type { TrackGroup } from "../hooks/useTrackState.js";
import {
  advanceRound,
  castingView,
  isCastingEmpty,
  MAX_CAST_DURATION,
  setManualDuration,
  stepBackRound,
  startNewCasting,
  type Casting,
} from "../model/track.js";

const rounds = (n: number) => `${n} ${n === 1 ? "round" : "rounds"}`;

/**
 * Rounds left on a summon spell (1 round per caster level), advanced by hand
 * at the table. One countdown covers every copy from the casting; hp and
 * conditions stay per copy in the tracker below. Reaching zero only says the
 * spell has ended: the statblock and tracked damage stay for correction.
 */
export function CastingPanel({
  casting,
  onChange,
  cl,
  group,
}: {
  casting: Casting;
  onChange: (next: (prev: Casting) => Casting) => void;
  cl: number | undefined;
  group: TrackGroup;
}) {
  const view = castingView(casting, cl);
  const [confirming, setConfirming] = useState(false);
  const startRef = useRef<HTMLButtonElement>(null);
  const advanceRef = useRef<HTMLButtonElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  // Disabling the button that was just pressed drops keyboard focus; hand it on.
  const handFocus = useRef<"back" | "advance" | null>(null);
  useEffect(() => {
    const target = handFocus.current;
    handFocus.current = null;
    if (target === "back") backRef.current?.focus();
    else if (target === "advance") advanceRef.current?.focus();
  });

  const tracking =
    group.states.length > 1 || group.states.some((s) => s.damage > 0 || s.conditions.length > 0);
  const canStartNew = !isCastingEmpty(casting) || tracking;

  const advance = () => {
    if (view.left === 1) handFocus.current = "back";
    onChange((prev) => advanceRound(prev, cl));
  };
  const back = () => {
    if (casting.elapsed <= 1) handFocus.current = "advance";
    onChange((prev) => stepBackRound(prev, cl));
  };
  const startNew = () => {
    onChange(() => startNewCasting());
    group.resetAll();
    setConfirming(false);
    handFocus.current = "advance";
  };

  let status: string;
  if (view.phase === "expired") {
    status = "Expired. Back a round undoes a slip.";
  } else if (view.phase === "last") {
    status = "Last round. The summon ends when this round does.";
  } else if (view.phase === "unknown") {
    status =
      view.elapsed > 0
        ? `${rounds(view.elapsed)} passed. Set the caster level or the duration to count down.`
        : "No caster level set. Enter the duration here or set CL above.";
  } else {
    status = `${rounds(view.left ?? 0)} left.`;
  }

  return (
    <section className="rpanel casting" data-phase={view.phase}>
      <header className="rpanel-header">
        <h2>Rounds left</h2>
        <button
          ref={startRef}
          type="button"
          className="btn-ghost"
          disabled={!canStartNew}
          aria-expanded={confirming}
          onClick={() => setConfirming(true)}
        >
          Start new casting
        </button>
      </header>
      <div className="rpanel-body">
        {confirming && (
          <div className="casting-confirm" role="group" aria-label="Start a new casting">
            <p>
              Start a new casting? Rounds go back to the full duration, and damage and conditions
              clear on every copy.
            </p>
            <button type="button" className="btn-act" onClick={startNew}>
              Start new casting
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => {
                setConfirming(false);
                queueMicrotask(() => startRef.current?.focus());
              }}
            >
              Keep this one
            </button>
          </div>
        )}

        <div className="casting-readout">
          <span className="casting-count num" aria-hidden="true">
            {view.left ?? "?"}
          </span>
          <span className="casting-of">
            {view.duration === null
              ? "duration unknown"
              : `of ${rounds(view.duration)} · ${view.elapsed} passed`}
          </span>
        </div>

        <p className="casting-status" role="status" aria-live="polite">
          {status}
        </p>

        {cl === undefined && (
          <label className="cl-input casting-manual">
            Rounds in the duration
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_CAST_DURATION}
              value={casting.manualDuration ?? ""}
              onChange={(e) => {
                const n = Number.parseInt(e.target.value, 10);
                onChange((prev) => setManualDuration(prev, Number.isFinite(n) ? n : undefined));
              }}
            />
          </label>
        )}

        <div className="casting-actions">
          <button
            ref={advanceRef}
            type="button"
            className="btn-act"
            disabled={view.left === null || view.left === 0}
            onClick={advance}
          >
            Next round
          </button>
          <button
            ref={backRef}
            type="button"
            className="btn-ghost"
            disabled={casting.elapsed === 0}
            onClick={back}
          >
            Back a round
          </button>
        </div>

        {view.clChange && (
          <p className="hint casting-note">
            CL changed from {view.clChange.from} to {view.clChange.to}; the {rounds(view.elapsed)}{" "}
            already passed still count.
          </p>
        )}
      </div>
    </section>
  );
}
