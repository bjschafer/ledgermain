/**
 * The bonus prepared-slot tracks that hang off a class's own slots: a cleric
 * or druid's domain slots and a specialist wizard's school slots. Both are one
 * slot per accessible spell level (a school slot is the same), filled from a
 * list the class's own picker does not offer, so the Cast and Prepare views
 * share this one component and its rows, and differ only in the config.
 */

import type { CharacterDoc } from "@pf1/schema";

import { NO_FREE_METAMAGIC } from "../../../model/freeMetamagic.js";
import { NO_METAMAGIC_DISCOUNT } from "../../../model/metamagic.js";
import { preparedSpells, removePreparedAt } from "../../../model/preparedSpells.js";
import { groupFamilies, groupPrepared } from "../../../model/spellRows.js";
import { TipButton } from "../../InfoTip.js";
import { SpellDetail } from "../../SpellDetail.js";
import { CastFamilyRows, type CastEnv } from "./CastRows.js";
import type { PreparedRow } from "./rowControls.js";
import { nameMatches, type SpellFilter, type SpellMode } from "./SpellFilterBar.js";
import type { SpellChoice } from "./usePreparedCaster.js";

export interface BonusSlotConfig {
  kind: "domain" | "school";
  /** Stored class tag the slots belong to. */
  classTag: string | undefined;
  /** Outer wrapper class (`domain-slots` / `school-slots`) and its title class. */
  className: string;
  titleClass: string;
  /** Modifier on each level section (`is-domain` / `is-school`). */
  levelClass: string;
  title: string;
  hint: string;
  /** Anchor id for the section's jump chip. */
  sectionId: string;
  /** Accessible spell levels, ascending. */
  levels: readonly number[];
  /** The spell's level in this pool, or undefined when it does not belong. */
  levelOf: (spellId: string) => number | undefined;
  capacity: (level: number) => number;
  levelLabel: (level: number) => string;
  /** What the pool is called inside a sentence: "domain slot", "school slot". */
  slotNoun: string;
  pickableByLevel: ReadonlyMap<number, SpellChoice[]>;
  pickerLabel: (level: number) => string;
  /** Shown when a level has nothing to pick from. */
  noPickable: (level: number) => string;
  prepare: (d: CharacterDoc, spellId: string) => CharacterDoc;
}

export function BonusSlotSection({
  cfg,
  mode,
  env,
  filter,
  onPrepare,
  openLevel,
}: {
  cfg: BonusSlotConfig;
  mode: SpellMode;
  env: CastEnv;
  filter: SpellFilter;
  onPrepare: (level: number) => void;
  openLevel?: number;
}) {
  const { doc, refData, update } = env;
  const rows: PreparedRow[] = [];
  preparedSpells(doc).forEach((p, index) => {
    if ((p.classTag ?? undefined) !== cfg.classTag) return;
    if ((p.kind ?? "normal") !== cfg.kind) return;
    const level = cfg.levelOf(p.spellId);
    if (level === undefined) return;
    rows.push({
      index,
      spellId: p.spellId,
      name: refData.spells[p.spellId]?.name ?? p.spellId,
      expended: p.expended,
      cost: 1,
      slotLevel: level,
      kind: cfg.kind,
      ...(p.classTag ? { classTag: p.classTag } : {}),
      baseLevel: level,
      metamagic: p.metamagic ?? [],
      discount: NO_METAMAGIC_DISCOUNT,
      freePlan: NO_FREE_METAMAGIC,
      permanentDefs: [],
    });
  });

  if (cfg.levels.length === 0) return null;

  const rowsAt = (level: number) =>
    rows.filter((r) => r.slotLevel === level).sort((a, b) => a.name.localeCompare(b.name));

  if (mode === "cast") {
    const shown = groupPrepared(rows).filter(
      (g) => nameMatches(g.name, filter.query) && (!filter.readyOnly || g.ready.length > 0),
    );
    const families = groupFamilies(shown);
    const withRows = cfg.levels.filter((l) => rowsAt(l).length > 0);
    const open = cfg.levels.filter((l) => rowsAt(l).length < cfg.capacity(l));
    if (filter.active && families.length === 0) return null;

    return (
      <div id={cfg.sectionId} className={cfg.className}>
        <header className="domain-slots-head">
          <h4 className={cfg.titleClass}>{cfg.title}</h4>
        </header>
        {withRows.map((level) => {
          const listed = families.filter((f) => f.head.slotLevel === level);
          if (listed.length === 0) return null;
          const here = rowsAt(level);
          const ready = here.filter((r) => !r.expended).length;
          return (
            <section key={level} className={`prep-level ${cfg.levelClass}`}>
              <header className="prep-head">
                <span className="prep-head-label">{cfg.levelLabel(level)}</span>
                <span className="prep-count">
                  {ready}/{cfg.capacity(level)} ready
                </span>
              </header>
              <CastFamilyRows families={listed} env={env} />
            </section>
          );
        })}
        {!filter.active && open.length > 0 && (
          <p className="prep-none prep-open-slots">
            Open {cfg.slotNoun}s at level {open.join(", ")}.{" "}
            <button type="button" className="spell-link" onClick={() => onPrepare(open[0]!)}>
              Prepare
            </button>
          </p>
        )}
      </div>
    );
  }

  return (
    <div id={cfg.sectionId} className={cfg.className}>
      <header className="domain-slots-head">
        <h4 className={cfg.titleClass}>{cfg.title}</h4>
        <p className="hint domain-slots-hint">{cfg.hint}</p>
      </header>

      {cfg.levels.map((level) => {
        const here = rowsAt(level);
        const total = cfg.capacity(level);
        const full = here.length >= total;
        const pickable = cfg.pickableByLevel.get(level) ?? [];

        return (
          <section key={level} className={`prep-level ${cfg.levelClass}`}>
            <header className="prep-head">
              <span className="prep-head-label">{cfg.levelLabel(level)}</span>
              <span className={`prep-count${here.length > total ? " is-over" : ""}`}>
                {here.length}/{total} prepared
              </span>
            </header>

            {here.length > 0 ? (
              <div className="prep-rows">
                {here.map((r) => {
                  const spellData = refData.spells[r.spellId];
                  return (
                    <div key={r.index} className={`prep-row${r.expended ? " is-expended" : ""}`}>
                      <div className="prep-row-main">
                        <div className="prep-name-line">
                          <span className="prep-name">{r.name}</span>
                          {r.expended && <span className="prep-spent-tag">cast</span>}
                        </div>
                        {spellData && (
                          <SpellDetail
                            spell={spellData}
                            spellLevel={level}
                            abilityMod={env.abilityMod}
                            casterLevel={env.casterLevel}
                          />
                        )}
                      </div>
                      <div className="prep-controls">
                        <button
                          type="button"
                          className="btn-ghost prep-x"
                          title="Unprepare: frees the slot"
                          aria-label={`unprepare ${r.name}`}
                          onClick={() => update((d) => removePreparedAt(d, r.index))}
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="prep-none">
                {cfg.slotNoun.charAt(0).toUpperCase() + cfg.slotNoun.slice(1)} empty.
              </p>
            )}

            {pickable.length > 0 ? (
              <details className="prep-add" open={openLevel === level ? true : undefined}>
                <summary>
                  {cfg.pickerLabel(level)}
                  {full && <span className="prep-full"> {cfg.slotNoun} filled</span>}
                </summary>
                <div className="prep-add-list">
                  {pickable.map((sp) => {
                    const count = here.filter((r) => r.spellId === sp.id && !r.expended).length;
                    const spellData = refData.spells[sp.id];
                    return (
                      <div key={sp.id} className="prep-add-row">
                        <div className="prep-row-main">
                          <span className="prep-name">{sp.name}</span>
                          {spellData && (
                            <SpellDetail
                              spell={spellData}
                              spellLevel={level}
                              abilityMod={env.abilityMod}
                              casterLevel={env.casterLevel}
                            />
                          )}
                        </div>
                        <div className="prep-controls">
                          {count > 0 && <span className="prep-have">prepared</span>}
                          <TipButton
                            className="pick-btn add"
                            aria-label={`prepare ${sp.name} in the ${cfg.slotNoun}`}
                            disabled={full}
                            disabledReason={`${cfg.slotNoun.charAt(0).toUpperCase() + cfg.slotNoun.slice(1)} is filled. Unprepare the current spell first.`}
                            onClick={() => update((d) => cfg.prepare(d, sp.id))}
                          >
                            Prepare
                          </TipButton>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </details>
            ) : (
              <p className="prep-none">{cfg.noPickable(level)}</p>
            )}
          </section>
        );
      })}
    </div>
  );
}
