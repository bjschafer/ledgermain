/**
 * The preparation half of a prepared caster's Spells panel: per-instance rows
 * with their metamagic, the pickers that fill each level's slots, and clearing
 * the loadout. Casting lives in the Cast view; nothing here spends a slot.
 */

import { useState, type ReactNode } from "react";

import type { CharacterDoc, DerivedSheet, RefData } from "@pf1/schema";

import { domainSecretMetamagicFor } from "../../../model/freeMetamagic.js";
import { metamagicEffectiveIncrease } from "../../../model/metamagic.js";
import {
  clearPrepared,
  oppositionCost,
  prepareSpell,
  removePreparedAt,
  setPreparedMetamagicLevels,
  togglePreparedMetamagic,
  unprepareSpell,
} from "../../../model/preparedSpells.js";
import type { CasterModel } from "../../../model/spellcasting.js";
import { spellKeyId, variantKeyOf } from "../../../model/spellRows.js";
import type { BuilderProps } from "../../builder/types.js";
import { TipButton } from "../../InfoTip.js";
import { SpellDetail } from "../../SpellDetail.js";
import { MetamagicControl, metamagicChips } from "./rowControls.js";
import { spellSectionId } from "./SpellFilterBar.js";
import type { PreparedCaster } from "./usePreparedCaster.js";
import { PrepRecipes } from "./PrepRecipes.js";

export function PreparedPrepare({
  doc,
  sheet,
  refData,
  update,
  casterTag,
  model,
  caster,
  openLevel,
  extra,
}: {
  doc: CharacterDoc;
  sheet: DerivedSheet;
  refData: RefData;
  update: BuilderProps["update"];
  casterTag: string;
  model: CasterModel;
  caster: PreparedCaster;
  /** A level whose picker opens on arrival (the Cast view's "open" link). */
  openLevel?: number;
  /** Bonus slot sections (domain, school) shown after the levels. */
  extra?: ReactNode;
}) {
  const [confirmClear, setConfirmClear] = useState(false);
  // Applying or removing metamagic re-buckets a prepared row into another slot
  // level, so it visibly jumps between sections. Flash the row on arrival so
  // the move reads as deliberate rather than a spell vanishing; the row
  // remounts when it moves, so the cue is driven from here by instance index.
  const [flashInstance, setFlashInstance] = useState<{ index: number; token: number } | null>(null);
  const flashRow = (index: number) =>
    setFlashInstance((prev) => ({ index, token: (prev?.token ?? 0) + 1 }));

  const {
    classTag,
    slots,
    rowsByLevel,
    preparedCountBySpell,
    knownByLevel,
    cantripList,
    casterLevel,
    abilityMod,
    abilityLabel,
    maxSlotLevel,
    owned,
    grantedSlugs,
  } = caster;
  const knownLabel = model.knownLabel.toLowerCase();

  return (
    <div className="spell-mode-panel is-prepare">
      <p className="hint spell-hint-line">
        Fill each level's slots from your {knownLabel}. What you prepare here is what you cast from
        the <strong>Cast</strong> tab.
      </p>

      {/* Wipe the loadout to re-prepare from scratch */}
      <div className="prep-actions">
        <PrepRecipes
          doc={doc}
          sheet={sheet}
          refData={refData}
          update={update}
          casterTag={casterTag}
        />
        {caster.totalPrepared > 0 &&
          (confirmClear ? (
            <>
              <span className="prep-clear-confirm-label">Clear all prepared spells?</span>
              <button
                type="button"
                className="pick-btn remove"
                onClick={() => {
                  update((d) => clearPrepared(d, classTag));
                  setConfirmClear(false);
                }}
              >
                Clear all
              </button>
              <button type="button" className="btn-ghost" onClick={() => setConfirmClear(false)}>
                Cancel
              </button>
            </>
          ) : (
            <button type="button" className="btn-ghost" onClick={() => setConfirmClear(true)}>
              Re-prepare from scratch
            </button>
          ))}
      </div>

      <div className="prep-levels">
        {slots.map(({ level, total, bonus }) => {
          const isCantrip = level === 0;
          const rows = rowsByLevel.get(level) ?? [];
          // Slot capacity is cost-weighted: an opposition-school spell prepared
          // into a normal slot occupies 2 (PF1 RAW), not 1.
          const usedCapacity = rows.reduce((s, r) => s + r.cost, 0);
          const remaining = total - usedCapacity;
          const over = usedCapacity > total;
          const full = remaining <= 0;
          const knownHere =
            isCantrip && model.grantsAllCantrips ? cantripList : (knownByLevel.get(level) ?? []);

          return (
            <section
              key={level}
              id={spellSectionId("prepare", casterTag, `L${level}`)}
              className="prep-level"
            >
              <header className="prep-head">
                <span className="prep-head-label">{isCantrip ? "Cantrips" : `Level ${level}`}</span>
                <span className={`prep-count${over ? " is-over" : ""}`}>
                  {usedCapacity}/{total} prepared
                  {bonus > 0 && (
                    <span className="prep-bonus">
                      {" "}
                      (+{bonus} {abilityLabel})
                    </span>
                  )}
                </span>
              </header>

              {rows.length > 0 ? (
                <div className="prep-rows">
                  {rows.map((r) => {
                    const spellData = refData.spells[r.spellId];
                    const spellKey = spellKeyId(variantKeyOf(r));
                    // DC/concentration use the EFFECTIVE level (base + Heighten
                    // only); `level` here is the metamagic-adjusted slot level.
                    const effectiveLevel = r.baseLevel + metamagicEffectiveIncrease(r.metamagic);
                    return (
                      <div key={r.index} className={`prep-row${r.expended ? " is-expended" : ""}`}>
                        {flashInstance?.index === r.index && (
                          <span
                            key={flashInstance.token}
                            className="prep-row-flash"
                            aria-hidden="true"
                          />
                        )}
                        <div className="prep-row-main">
                          <div className="prep-name-line">
                            <span className="prep-name">{r.name}</span>
                            {r.cost === 2 && (
                              <span className="prep-opposition-badge">costs 2 slots</span>
                            )}
                            {r.metamagic.length > 0 && (
                              <span className="prep-mm-badge" title="Metamagic applied">
                                base L{r.baseLevel}
                              </span>
                            )}
                            {r.expended && !isCantrip && (
                              <span className="prep-spent-tag">cast</span>
                            )}
                          </div>
                          {spellData && (
                            <SpellDetail
                              spell={spellData}
                              spellLevel={effectiveLevel}
                              slotLevel={level}
                              abilityMod={abilityMod}
                              casterLevel={casterLevel}
                              metamagic={r.metamagic}
                            />
                          )}
                          {!isCantrip && (
                            <MetamagicControl
                              chips={metamagicChips(owned, grantedSlugs, r.permanentDefs)}
                              applied={r.metamagic}
                              baseLevel={r.baseLevel}
                              maxSlotLevel={maxSlotLevel}
                              discount={r.discount}
                              plan={r.freePlan}
                              onToggleFree={(sourceId) => {
                                caster.toggleArmed(spellKey, sourceId);
                                flashRow(r.index);
                              }}
                              onToggle={(slug) => {
                                update((d) => togglePreparedMetamagic(d, r.index, slug));
                                flashRow(r.index);
                              }}
                              onSetLevels={(slug, n) => {
                                update((d) => setPreparedMetamagicLevels(d, r.index, slug, n));
                                flashRow(r.index);
                              }}
                            />
                          )}
                        </div>
                        <div className="prep-controls">
                          {isCantrip && <span className="prep-atwill">at will</span>}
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
                <p className="prep-none">None prepared.</p>
              )}

              {knownHere.length > 0 ? (
                <details className="prep-add" open={openLevel === level ? true : undefined}>
                  <summary>
                    {isCantrip && model.grantsAllCantrips
                      ? "Prepare from granted cantrips…"
                      : `Prepare from ${knownLabel}…`}
                    {full && <span className="prep-full"> all slots filled</span>}
                  </summary>
                  <div className="prep-add-list">
                    {knownHere.map((sp) => {
                      const count = preparedCountBySpell.get(sp.id) ?? 0;
                      const cantripPrepared = isCantrip && count > 0;
                      const spellData = refData.spells[sp.id];
                      const cost = spellData ? oppositionCost(spellData, doc, refData) : 1;
                      const wontFit = remaining < cost;
                      return (
                        <div key={sp.id} className="prep-add-row">
                          <div className="prep-row-main">
                            <span className="prep-name">{sp.name}</span>
                            {cost === 2 && (
                              <span className="prep-opposition-badge">costs 2 slots</span>
                            )}
                            {spellData && (
                              <SpellDetail
                                spell={spellData}
                                spellLevel={level}
                                abilityMod={abilityMod}
                                casterLevel={casterLevel}
                              />
                            )}
                          </div>
                          <div className="prep-controls">
                            {count > 0 && (
                              <span className="prep-have">
                                {isCantrip ? "prepared" : `×${count}`}
                              </span>
                            )}
                            {count > 0 && (
                              <button
                                type="button"
                                className="pick-btn remove"
                                aria-label={`unprepare one ${sp.name}`}
                                onClick={() =>
                                  update((d) => unprepareSpell(d, sp.id, undefined, classTag))
                                }
                              >
                                −
                              </button>
                            )}
                            <TipButton
                              className="pick-btn add"
                              aria-label={`prepare ${sp.name}`}
                              disabled={wontFit || cantripPrepared}
                              disabledReason={
                                cantripPrepared
                                  ? "Cantrips cast at will. No need to prepare more than one."
                                  : cost === 2
                                    ? `${sp.name} is an opposition-school spell and costs 2 slots: only ${remaining} remaining.`
                                    : `All ${total} level-${level} slot${total === 1 ? "" : "s"} are filled. Unprepare one first.`
                              }
                              onClick={() =>
                                update((d) =>
                                  prepareSpell(
                                    d,
                                    sp.id,
                                    classTag,
                                    domainSecretMetamagicFor(d, sp.id),
                                  ),
                                )
                              }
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
                <p className="prep-none prep-nobook">
                  No level-{level} spells in your {knownLabel}.
                </p>
              )}
            </section>
          );
        })}
      </div>

      {extra}
    </div>
  );
}
