import { Fragment, useId, useState, type ReactNode } from "react";

import { Caret } from "./Caret.js";

/** One row of a chip's source panel. */
export interface ChipSource {
  source: string;
  /** Right-hand detail, e.g. a sense's range. */
  detail?: string;
  /** False for a grant that's overridden or currently off: struck through, as in a seal's breakdown. */
  applied: boolean;
}

export interface ChipEntry {
  key: string;
  label: ReactNode;
  /** Extra class on the chip, e.g. `immunity-chip`. */
  className?: string;
  sources: ChipSource[];
  /** What the sheet does with it, shown under the sources. */
  note?: string;
}

/**
 * A wrapping row of read-only chips (immunities, senses, proficiencies). Each
 * opens its sources in a panel directly beneath it, one at a time. The panel
 * takes a full line of the row, so chips after the open one on the same line
 * drop below it until it closes.
 */
export function ChipStrip({ chips }: { chips: ChipEntry[] }) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const baseId = useId();

  return (
    <div className="prof-strip">
      {chips.map((chip, i) => {
        const open = chip.key === openKey;
        const panelId = `${baseId}-${i}`;
        return (
          <Fragment key={chip.key}>
            <button
              type="button"
              className={`prof-chip source-chip${chip.className ? ` ${chip.className}` : ""}`}
              aria-expanded={open}
              aria-controls={open ? panelId : undefined}
              onClick={() => setOpenKey(open ? null : chip.key)}
            >
              {chip.label}
              <span className="caret">
                <Caret open={open} />
              </span>
            </button>
            {open ? (
              <div id={panelId} className="prov chip-sources">
                <div className="prov-title">
                  <span>{chip.sources.length > 1 ? "Sources" : "Source"}</span>
                </div>
                {chip.sources.map((s, j) => (
                  <div key={`${s.source}-${j}`} className={`prov-row${s.applied ? "" : " struck"}`}>
                    <span className="src">{s.source}</span>
                    {s.detail ? <span className="val">{s.detail}</span> : null}
                  </div>
                ))}
                {chip.note ? <p className="chip-sources-note">{chip.note}</p> : null}
              </div>
            ) : null}
          </Fragment>
        );
      })}
    </div>
  );
}
