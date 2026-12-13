/**
 * The in-play half of a prepared caster's Spells panel: per-level ready
 * counts, grouped rows with Cast and Recover, search, Ready only and level
 * jumps. Reads only; every button here goes through `setExpendedAt` or the
 * buff apply, never through preparation.
 */

import { useState, type ReactNode } from "react";

import type { CasterModel } from "../../../model/spellcasting.js";
import { groupFamilies, groupPrepared, type SpellFamily } from "../../../model/spellRows.js";
import { CastFamilyRows, type CastEnv } from "./CastRows.js";
import {
  CantripsLine,
  nameMatches,
  SpellFilterBar,
  SpellFilterMiss,
  spellSectionId,
  type SpellFilter,
  type SpellJump,
} from "./SpellFilterBar.js";
import type { PreparedCaster } from "./usePreparedCaster.js";
import type { PreparedRow } from "./rowControls.js";

export function PreparedCast({
  env,
  model,
  caster,
  filter,
  onPrepare,
  extra,
  extraJumps,
}: {
  env: CastEnv;
  model: CasterModel;
  caster: PreparedCaster;
  filter: SpellFilter;
  /** Switch to Prepare, optionally at one spell level's picker. */
  onPrepare: (level?: number) => void;
  /** Bonus slot sections (domain, school, spirit magic) shown after the levels. */
  extra?: ReactNode;
  extraJumps?: readonly SpellJump[];
}) {
  const [cantripsOpen, setCantripsOpen] = useState(false);
  const { slots, rowsByLevel } = caster;

  if (caster.totalPrepared === 0) {
    return (
      <div className="spell-mode-panel is-cast">
        <p className="hint spell-hint-line prep-empty">
          Nothing prepared yet.{" "}
          <button type="button" className="spell-link" onClick={() => onPrepare()}>
            Prepare spells
          </button>{" "}
          from your {model.knownLabel.toLowerCase()} to fill the day's slots.
        </p>
        {extra}
      </div>
    );
  }

  const allRows: PreparedRow[] = [...rowsByLevel.values()].flat();
  const shown = groupPrepared(allRows).filter(
    (g) => nameMatches(g.name, filter.query) && (!filter.readyOnly || g.ready.length > 0),
  );
  const families = groupFamilies(shown);
  // A metamagic variant sits under its plain spell even when it fills a higher
  // slot, so the level it counts against can differ from the section it is in.
  const familiesByLevel = new Map<number, SpellFamily<PreparedRow>[]>();
  const displacedTo = new Map<number, { name: string; label: string; level: number }[]>();
  for (const f of families) {
    (
      familiesByLevel.get(f.head.slotLevel) ??
      familiesByLevel.set(f.head.slotLevel, []).get(f.head.slotLevel)!
    ).push(f);
    for (const v of f.variants) {
      if (v.slotLevel === f.head.slotLevel) continue;
      (displacedTo.get(v.slotLevel) ?? displacedTo.set(v.slotLevel, []).get(v.slotLevel)!).push({
        name: f.head.name,
        label: v.variant.metamagic,
        level: f.head.slotLevel,
      });
    }
  }

  const cantripFamilies = familiesByLevel.get(0) ?? [];
  const cantripCount = (rowsByLevel.get(0) ?? []).length;
  const levels = slots.filter((s) => s.level >= 1);
  const sectionShown = (level: number) =>
    !filter.active || (familiesByLevel.get(level)?.length ?? 0) > 0;
  const visibleLevels = levels.filter((s) => sectionShown(s.level));
  const cantripsVisible = cantripFamilies.length > 0;
  const nothingShown = filter.active && visibleLevels.length === 0 && !cantripsVisible;

  const jumps: SpellJump[] = [
    ...visibleLevels.map((s) => ({
      id: spellSectionId("cast", env.casterTag, `L${s.level}`),
      label: `L${s.level}`,
    })),
    ...(extraJumps ?? []),
  ];

  return (
    <div className="spell-mode-panel is-cast">
      <SpellFilterBar filter={filter} jumps={jumps} />

      {cantripCount > 0 && (filter.searching ? cantripsVisible : true) && (
        <CantripsLine
          id={spellSectionId("cast", env.casterTag, "L0")}
          count={cantripCount}
          open={cantripsOpen || filter.searching}
          onToggle={() => setCantripsOpen((v) => !v)}
        >
          <CastFamilyRows families={cantripFamilies} env={env} atWill />
        </CantripsLine>
      )}

      {nothingShown && <SpellFilterMiss filter={filter} what="prepared spells" />}

      <div className="prep-levels">
        {visibleLevels.map(({ level, total, bonus }) => {
          const rows = rowsByLevel.get(level) ?? [];
          const ready = rows.filter((r) => !r.expended).length;
          // Slot capacity is cost-weighted: an opposition-school spell occupies 2.
          const used = rows.reduce((s, r) => s + r.cost, 0);
          const open = Math.max(0, total - used);
          const listed = familiesByLevel.get(level) ?? [];
          const displaced = displacedTo.get(level) ?? [];
          return (
            <section
              key={level}
              id={spellSectionId("cast", env.casterTag, `L${level}`)}
              className="prep-level"
            >
              <header className="prep-head">
                <span className="prep-head-label">Level {level}</span>
                <span className={`prep-count${used > total ? " is-over" : ""}`}>
                  {ready}/{total} ready
                  {open > 0 && (
                    <>
                      {" · "}
                      <button
                        type="button"
                        className="spell-link"
                        title={`Prepare spells into the open level-${level} slots`}
                        onClick={() => onPrepare(level)}
                      >
                        {open} open
                      </button>
                    </>
                  )}
                  {bonus > 0 && (
                    <span className="prep-bonus">
                      {" "}
                      (+{bonus} {caster.abilityLabel})
                    </span>
                  )}
                </span>
              </header>
              {rows.length > 0 &&
                (listed.length > 0 ? (
                  <CastFamilyRows families={listed} env={env} />
                ) : (
                  !filter.active && <p className="prep-none">None prepared.</p>
                ))}
              {rows.length > 0 &&
                displaced.map((d) => (
                  <p key={`${d.name}|${d.label}`} className="prep-none prep-displaced">
                    {d.name} with metamagic fills a slot here. It is listed under {d.name} in level{" "}
                    {d.level}.
                  </p>
                ))}
            </section>
          );
        })}
      </div>

      {extra}
    </div>
  );
}
