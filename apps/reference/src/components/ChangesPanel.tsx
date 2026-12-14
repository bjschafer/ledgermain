import type { Monster } from "@pf1/schema";
import { useId, useMemo, useState } from "react";

import { DIFF_SECTIONS, explainAdjustments, type DiffRow } from "../model/adjust/diff.js";
import type { AdjustNote, AdjustResult, StatblockAdjustment } from "../model/adjust/types.js";

function Sources({ names }: { names: readonly string[] }) {
  if (names.length === 0) return null;
  return <span className="sb-change-src">{names.join(", ")}</span>;
}

function ChangeValue({ row }: { row: DiffRow }) {
  if (row.kind === "changed" && row.from !== undefined) {
    return (
      <span className="sb-change-value">
        <span className="sb-change-from">{row.from}</span>
        <span aria-hidden="true"> → </span>
        <span className="sr-only"> to </span>
        <span className="sb-change-to">{row.to}</span>
      </span>
    );
  }
  return (
    <span className="sb-change-value">
      <span className="sb-change-tag">{row.kind}</span>{" "}
      <span className={row.kind === "removed" ? "sb-change-from" : "sb-change-to"}>
        {row.kind === "removed" ? row.from : row.to}
      </span>
    </span>
  );
}

/**
 * "Show changes" for an adjusted statblock: each value the adjustments moved
 * as base → adjusted, with the sources that move it, then the notes that
 * still need doing by hand. It only reads the computed result, so opening it
 * touches no tracker, template or URL state.
 */
export function ChangesPanel({
  base,
  adjustments,
  result,
  extraNotes,
  copy,
}: {
  base: Monster;
  adjustments: readonly StatblockAdjustment[];
  result: AdjustResult;
  /** Caveats from outside the adjustment pipeline that the reader must apply by hand. */
  extraNotes?: readonly AdjustNote[];
  /** 1-based copy number when several copies share the page; their conditions differ. */
  copy?: number;
}) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const changes = useMemo(
    () => explainAdjustments(base, adjustments, result, extraNotes),
    [base, adjustments, result, extraNotes],
  );
  if (adjustments.length === 0 && changes.byHand.length === 0) return null;

  return (
    <div className="sb-changes no-print">
      <button
        type="button"
        className="btn-ghost sb-changes-toggle"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? "Hide changes" : "Show changes"}
      </button>
      <div id={bodyId} className="sb-changes-body" hidden={!open}>
        {changes.rows.length > 0 && (
          <p className="sb-changes-note">
            Base → adjusted{copy ? `, copy ${copy}` : ""}. The statblock already includes these.
          </p>
        )}
        {changes.rows.length === 0 && changes.byHand.length === 0 && (
          <p className="sb-changes-note">No printed value changes.</p>
        )}
        {DIFF_SECTIONS.map((section) => {
          const rows = changes.rows.filter((row) => row.section === section);
          if (rows.length === 0) return null;
          return (
            <section key={section} className="sb-changes-section">
              <h4 className="sb-changes-legend">{section}</h4>
              <ul className="sb-changes-list">
                {rows.map((row, i) => (
                  <li key={row.id} className="sb-change">
                    {rows[i - 1]?.label === row.label ? (
                      <span className="sr-only">{row.label}</span>
                    ) : (
                      <span className="sb-change-label">{row.label}</span>
                    )}
                    <ChangeValue row={row} />
                    <Sources names={row.sources} />
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
        {changes.byHand.length > 0 && (
          <section className="sb-changes-section">
            <h4 className="sb-changes-legend">By hand</h4>
            <ul className="sb-changes-list">
              {changes.byHand.map((note) => (
                <li key={note.text} className="sb-change sb-change-hand">
                  <span className="sb-change-text">{note.text}</span>
                  <Sources names={note.sources} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
