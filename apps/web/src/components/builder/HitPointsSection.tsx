/**
 * Hit Points builder section. Honours the HP mode from build.settings:
 * - average/max: shows computed max + breakdown summary, legacy override field.
 * - rolled: shows a per-level roll entry list (L1 read-only / always maxed).
 */
import { sectionStep } from "../../model/buildSections.js";
import { setHpRoll, setMaxHpOverride } from "../../model/doc.js";
import { hpRollRows } from "../../model/hp.js";
import { HeartIcon } from "../icons.js";
import { NumberField } from "./NumberField.js";
import { Panel } from "./Panel.js";
import type { BuilderProps } from "./types.js";

export function HitPointsSection({ doc, sheet, refData, update }: BuilderProps) {
  const auto = sheet.hp.auto;
  const mode = doc.build.settings?.hpMode ?? "average";
  const hpRolls = doc.build.hpRolls ?? [];
  const levelRows = hpRollRows(doc, refData);

  const hasOverride = doc.build.maxHpOverride != null && doc.build.maxHpOverride > 0;

  return (
    <Panel
      resizable={false}
      title="Hit Points"
      step={sectionStep("section-hp")}
      icon={<HeartIcon />}
      storageKey="panel:HitPoints"
      right={
        <span className="hint">
          {mode === "rolled" ? `rolled · max ${sheet.hp.max}` : `average ${auto}`}
        </span>
      }
    >
      {mode === "rolled" ? (
        <>
          <p className="hint" style={{ marginBottom: 8 }}>
            Enter your rolls per character level. Level 1 is always maxed (PF1 standard).
          </p>
          {levelRows.length === 0 ? (
            <p className="empty">No class levels yet.</p>
          ) : (
            <div className="hp-rolls-list">
              {levelRows.map(({ charLevel, average, dice, firstDie }) => {
                const displayVal = firstDie ?? hpRolls[charLevel - 1] ?? average;
                return (
                  <div className="hp-roll-row" key={charLevel}>
                    <span className="hp-roll-level">Lv {charLevel}</span>
                    {firstDie !== undefined ? (
                      <>
                        <span className="hp-roll-info">
                          {firstDie} (d{firstDie}, L1 always maxed)
                        </span>
                        <span className="num" style={{ textAlign: "right", color: "var(--muted)" }}>
                          {displayVal}
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="hp-roll-info">
                          {dice.map((die) => `d${die}`).join(" or ")}
                        </span>
                        <NumberField
                          className="num"
                          size={3}
                          value={displayVal}
                          min={1}
                          max={dice[0]}
                          onCommit={(n) => update((d) => setHpRoll(d, charLevel, n))}
                          aria-label={`HP roll for level ${charLevel}`}
                        />
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          <div style={{ marginTop: 12 }}>
            <span className="hint">Total max HP: </span>
            <strong className="num">{sheet.hp.max}</strong>
            {auto !== sheet.hp.max && <span className="hint"> · average would be {auto}</span>}
          </div>
        </>
      ) : (
        /* average / max mode — keep the legacy override field */
        <div className="hp-override-row">
          <label className="hp-override-label" htmlFor="hp-override-input">
            Max HP
            {hasOverride ? (
              <span className="hp-override-badge">override active</span>
            ) : (
              <span className="hp-override-badge hp-override-badge--auto">using {mode}</span>
            )}
          </label>
          <NumberField
            className="num"
            size={6}
            value={doc.build.maxHpOverride ?? auto}
            min={1}
            max={100000}
            allowEmpty
            onCommit={(n) => update((d) => setMaxHpOverride(d, n ?? null))}
            aria-label="Max HP override"
          />
          <button
            type="button"
            className="btn-ghost"
            disabled={!hasOverride}
            onClick={() => update((d) => setMaxHpOverride(d, null))}
          >
            reset to {mode}
          </button>
        </div>
      )}
    </Panel>
  );
}
