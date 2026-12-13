import { useState, type ReactNode } from "react";

import {
  BLOODRAGE_BUFF,
  BLOODRAGE_BUFF_ID,
  classFeatureLevel,
  COGNATOGEN_BUFFS,
  isItemActivationPoolId,
  OCCULTIST_PHYSICAL_ABILITIES,
  OCCULTIST_SCHOOLS,
  RASUGEN_BUFF,
  RASUGEN_BUFF_ID,
  resolveKineticistDefense,
  slaClaimedPoolIds,
  type DerivedResourcePool,
  type ToggleBuffOption,
} from "@pf1/engine";
import type { AbilityId, Buff, CharacterDoc, DerivedSheet, RefData } from "@pf1/schema";

import { AbilityTypeTag, FeatureDescription } from "../builder/ClassFeaturesList.js";
import { NumberField } from "../builder/NumberField.js";
import { Panel } from "../builder/Panel.js";
import { FlaskIcon } from "../icons.js";
import { toggleItemBuff, toggleLinkedBuff, toggleTableBuff } from "../../model/buffs.js";
import { dropUnavailableCombatStyles } from "../../model/combatStances.js";
import { setMartialFlexibilityFeat } from "../../model/doc.js";
import {
  clearKineticistDefenseBurn,
  kineticUtilityActions,
  setKineticistDefenseBurn,
  setKineticistShroudMode,
} from "../../model/kineticistBuild.js";
import { applyGrantedTempHp } from "../../model/hp.js";
import { PinToggle } from "./PinToggle.js";
import { useResourceActions } from "./resourceActions.js";
import { MartialFlexibilityDialog } from "./MartialFlexibilityDialog.js";
import { newDaySummary } from "../../model/rest.js";
import { showToast } from "../../state/toast.js";
import {
  knownOccultistSchoolTags,
  setOccultistFocusInvested,
  setOccultistPhysicalEnhancementAbility,
  totalOccultistFocusInvested,
} from "../../model/occultistImplements.js";
import {
  arcanistExploitActions,
  type ArcanistExploitAction,
} from "../../model/arcanistExploits.js";
import {
  phrenicAmplificationActions,
  type PhrenicAmplificationAction,
} from "../../model/psychicAmplifications.js";
import {
  addManualPool,
  poolCadenceLabel,
  remaining,
  removePool,
  restAllResourcesWithRecovery,
} from "../../model/resources.js";
import type { BuilderProps } from "../builder/types.js";

/**
 * Drain/restore limited-use pools. Class-feature pools (Rage rounds/day, Channel
 * Energy) are derived from `uses.maxFormula`; anything else is a manual pool.
 * Item charges live on the gear itself and are spent from {@link ItemsPanel};
 * prepared spell slots have their own panel ({@link PreparedSpellsPanel}).
 */
export function ResourcesPanel({ doc, sheet, refData, update, undoLast }: BuilderProps) {
  const { derived, drain, restore, spendAmount, drainManual, restoreManual } = useResourceActions({
    doc,
    sheet,
    refData,
    update,
  });
  const derivedIds = new Set(derived.map((p) => p.id));
  // Pools whose uses counter lives on the Spell-Like Abilities panel — still
  // derived (they rest and sync like any pool), just not rendered twice.
  const slaClaimed = slaClaimedPoolIds(sheet.spellLikeAbilities);
  const visiblePools = derived.filter((pool) => !slaClaimed.has(pool.id));
  // A multiclass character can carry two pools with the same display name
  // (cleric and paladin Channel Energy); the class tag keeps their actions apart.
  const poolNameCounts = new Map<string, number>();
  for (const pool of visiblePools) {
    poolNameCounts.set(pool.name, (poolNameCounts.get(pool.name) ?? 0) + 1);
  }
  // An item pool outlives unequipping the item, so swapping boots can't
  // refill it; it just isn't shown until the item is back on.
  const manualEntries = Object.entries(doc.live.resources).filter(
    ([id]) => !derivedIds.has(id) && !isItemActivationPoolId(id),
  );
  // Same caster-level floor `BuffsPanel` uses for a newly-added buff's
  // duration suggestion — a linked-buff toggle is just a shortcut into the
  // same `addBuff`/`removeBuff` transitions that panel uses.
  const casterLevel = Math.max(1, sheet.level);

  const [label, setLabel] = useState("");
  const [poolMax, setPoolMax] = useState(4);

  const hasAny = visiblePools.length > 0 || manualEntries.length > 0;

  return (
    <Panel
      title="Resources"

      icon={<FlaskIcon />}
      storageKey="panel:Resources"
      right={
        <button
          type="button"
          className="btn-ghost rest"
          title="Refill every pool below. The New day button at the top also heals and refreshes spells."
          onClick={() => {
            const next = clearKineticistDefenseBurn(restAllResourcesWithRecovery(doc, derived));
            update(() => next);
            showToast({
              message: newDaySummary(doc, next, derived) || "Pools already full",
              action: undoLast ? { label: "Undo", onAction: undoLast } : undefined,
            });
          }}
        >
          Refill all
        </button>
      }
    >
      {!hasAny ? (
        <div className="empty">No pools. Add a one-off pool below.</div>
      ) : (
        <div className="res-list">
          {visiblePools.map((pool) => {
            const stored = doc.live.resources[pool.id];
            const used = stored?.used ?? 0;
            return (
              <div key={pool.id} className="res-group">
                <ResourceRow
                  name={pool.name}
                  spokenName={
                    (poolNameCounts.get(pool.name) ?? 0) > 1
                      ? `${pool.name} (${pool.classTag})`
                      : undefined
                  }
                  sub={poolCadenceLabel(pool.per)}
                  detail={pool.detail}
                  description={
                    pool.itemActivation
                      ? refData.items[pool.itemActivation.itemId]?.description
                      : refData.classFeatures[pool.id]?.description
                  }
                  abilityType={refData.classFeatures[pool.id]?.abilityType}
                  left={pool.max - used}
                  max={pool.max}
                  onDrain={() => drain(pool)}
                  onRestore={() => restore(pool)}
                  linkedBuffIds={pool.linkedBuffIds}
                  tableOptions={pool.tableOptions}
                  refData={refData}
                  activeBuffs={doc.live.activeBuffs}
                  casterLevel={pool.itemActivation?.casterLevel ?? casterLevel}
                  itemPool={pool.itemActivation ? pool : undefined}
                  update={update}
                  pin={
                    <PinToggle
                      doc={doc}
                      update={update}
                      target={{ kind: "resource", key: pool.id }}
                      name={pool.name}
                    />
                  }
                />
                {pool.name === "Martial Flexibility" && (
                  <MartialFlexibilityPicker
                    doc={doc}
                    sheet={sheet}
                    refData={refData}
                    update={update}
                  />
                )}
                {pool.name === "Mental Focus" && (
                  <MentalFocusInvestmentPanel doc={doc} pool={pool} update={update} />
                )}
                {pool.name === "Burn" && pool.classTag === "kineticist" && (
                  <>
                    <ElementalDefensePanel
                      doc={doc}
                      refData={refData}
                      burnHeld={used}
                      update={update}
                    />
                    <KineticUtilityActionsPanel doc={doc} refData={refData} sheet={sheet} />
                  </>
                )}
                {pool.name === "Phrenic Pool" && pool.classTag === "psychic" && (
                  <PhrenicAmplificationActionsPanel
                    doc={doc}
                    refData={refData}
                    left={pool.max - used}
                    onSpend={(n) => spendAmount(pool, n)}
                  />
                )}
                {pool.name === "Arcane Reservoir" && pool.classTag === "arcanist" && (
                  <ArcanistExploitActionsPanel
                    doc={doc}
                    refData={refData}
                    sheet={sheet}
                    left={pool.max - used}
                    onSpend={(n) => spendAmount(pool, n)}
                  />
                )}
              </div>
            );
          })}
          {manualEntries.map(([id, pool]) => (
            <ResourceRow
              key={id}
              name={id}
              sub="manual"
              left={remaining(pool)}
              max={pool.max}
              onDrain={() => drainManual(id)}
              onRestore={() => restoreManual(id)}
              onRemove={() => update((d) => removePool(d, id))}
              pin={
                <PinToggle
                  doc={doc}
                  update={update}
                  target={{ kind: "resource", key: id }}
                  name={id}
                />
              }
            />
          ))}
        </div>
      )}

      <h4 className="tracker-sub">Add a manual pool</h4>
      <div className="res-add">
        <input
          type="text"
          placeholder="e.g. Boon uses"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        />
        <NumberField
          className="num"
          size={3}
          value={poolMax}
          min={0}
          commitOnChange
          onCommit={(n) => setPoolMax(n)}
          aria-label="New pool max"
        />
        <button
          type="button"
          className="pick-btn add"
          onClick={() => {
            update((d) => addManualPool(d, label, Number.isNaN(poolMax) ? 0 : poolMax));
            setLabel("");
          }}
        >
          Add
        </button>
      </div>
    </Panel>
  );
}

function ResourceRow({
  name,
  spokenName,
  sub,
  detail,
  description,
  abilityType,
  left,
  max,
  onDrain,
  onRestore,
  onRemove,
  linkedBuffIds,
  tableOptions,
  refData,
  activeBuffs,
  casterLevel,
  itemPool,
  update,
  pin,
}: {
  name: string;
  /** Disambiguates action names when another pool shares this display name. */
  spokenName?: string;
  /** Short cadence label ("per day", "manual"), rendered as a chip beside the name. Null for none. */
  sub: string | null;
  /**
   * The pool's own prose summary (`DerivedResourcePool.detail`) — a sentence,
   * not a label, so it gets its own readable line rather than sharing the
   * chip's uppercase micro-type.
   */
  detail?: string;
  /** Class feature's vendored HTML prose, when this row is a derived pool with one (issue: bare counters). */
  description?: string;
  /** Raw `ClassFeature.abilityType` of the feature this pool belongs to; manual pools have none. */
  abilityType?: string;
  left: number;
  max: number;
  onDrain: () => void;
  onRestore: () => void;
  onRemove?: () => void;
  /** Buff ids this pool's power can activate (see `DerivedResourcePool.linkedBuffIds`) — omitted for manual pools. */
  linkedBuffIds?: string[];
  /** Hand-authored toggleable effects with no `RefData.buffs` entry (see `DerivedResourcePool.tableOptions`). */
  tableOptions?: ToggleBuffOption[];
  refData?: RefData;
  activeBuffs?: CharacterDoc["live"]["activeBuffs"];
  casterLevel?: number;
  /** Set for a magic item's pool, whose Activate spends the pool (see `toggleItemBuff`). */
  itemPool?: DerivedResourcePool;
  update?: (fn: (d: CharacterDoc) => CharacterDoc) => void;
  /** The row's Pin/Unpin button. */
  pin?: ReactNode;
}) {
  // Manual pools carry no toggles, so none of this context is passed for them.
  const toggleCtx =
    refData && activeBuffs && update && (linkedBuffIds?.length || tableOptions?.length)
      ? { refData, activeBuffs, update }
      : null;
  const hasBody = Boolean(detail || description || toggleCtx);
  const actionName = spokenName ?? name;
  return (
    <div className="res-row pool-row">
      <div className="res-head">
        <span className="res-name">
          {name}
          <AbilityTypeTag abilityType={abilityType} />
        </span>
        {sub ? <span className="res-sub">{sub}</span> : null}
        {pin}
      </div>
      <div className="res-count num">
        {left}
        <span className="res-slash">/</span>
        {max}
      </div>
      <div className="res-btns">
        <button
          type="button"
          className="btn-ghost"
          onClick={onDrain}
          disabled={left <= 0}
          aria-label={`spend ${actionName}`}
        >
          −
        </button>
        <button
          type="button"
          className="btn-ghost"
          onClick={onRestore}
          disabled={left >= max}
          aria-label={`restore ${actionName}`}
        >
          +
        </button>
        {onRemove ? (
          <button
            type="button"
            className="btn-ghost"
            onClick={onRemove}
            aria-label={`remove ${actionName}`}
          >
            ✕
          </button>
        ) : null}
      </div>
      {hasBody ? (
        <div className="res-body">
          {detail ? <div className="res-detail">{detail}</div> : null}
          {toggleCtx ? (
            <div className="res-linked-buffs">
              {linkedBuffIds?.map((buffId) => (
                <LinkedBuffToggle
                  key={buffId}
                  buffId={buffId}
                  casterLevel={casterLevel ?? 1}
                  itemPool={itemPool}
                  exhausted={left <= 0}
                  {...toggleCtx}
                />
              ))}
              {tableOptions?.map((option) => (
                <TableBuffToggle key={option.id} option={option} {...toggleCtx} />
              ))}
            </div>
          ) : null}
          {description ? <FeatureDescription html={description} /> : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Buffs linked from a resource pool that have no `refData.buffs` entry to
 * resolve against (Bloodrager's Bloodrage; the alchemist's Cognatogen and
 * mnemostiller's Rasugen — see `@pf1/engine`'s `bloodrage.ts`/`cognatogen.ts`/
 * `rasugen.ts` doc comments for why they're hand-authored rather than
 * vendored). Checked as a fallback in {@link LinkedBuffToggle} below.
 */
const SYNTHETIC_LINKED_BUFFS: Readonly<Record<string, Buff>> = {
  [BLOODRAGE_BUFF_ID]: BLOODRAGE_BUFF,
  ...COGNATOGEN_BUFFS,
  [RASUGEN_BUFF_ID]: RASUGEN_BUFF,
};

/**
 * Activate/deactivate a buff linked to this pool's power (Rage → "Rage",
 * Inspire Courage → "Inspire Courage", Aura of Protection domain power →
 * "Aura of Protection", Bloodrage → "Bloodrage" — see
 * `DerivedResourcePool.linkedBuffIds`). This is a pure shortcut into the
 * same `addBuff`/`removeBuff` transitions `BuffsPanel` uses — toggling here
 * makes the buff show up (or disappear) there too, recomputed exactly as if
 * the player had added it by hand. Deliberately does NOT touch a class
 * pool's `used` counter (see `deriveResourcePools`'s doc comment on
 * `linkedBuffIds` for why a round-maintained buff and a per-day/per-use pool
 * count aren't the same thing); a magic item's pool is the exception, since
 * its budget is the buff (`toggleItemBuff`). Renders nothing for a buff id
 * that resolves against neither `refData.buffs` NOR `SYNTHETIC_LINKED_BUFFS`
 * (shouldn't happen — `linkedBuffIds` only ever contains ids resolved against
 * one or the other — but keeps this defensive rather than crashing on a
 * future data change).
 */
function LinkedBuffToggle({
  buffId,
  refData,
  activeBuffs,
  casterLevel,
  itemPool,
  exhausted,
  update,
}: {
  buffId: string;
  refData: RefData;
  activeBuffs: CharacterDoc["live"]["activeBuffs"];
  casterLevel: number;
  itemPool?: DerivedResourcePool;
  /** The pool is empty: an item pool can't activate (a class pool's toggle never spends it). */
  exhausted: boolean;
  update: (fn: (d: CharacterDoc) => CharacterDoc) => void;
}) {
  const buff = refData.buffs[buffId] ?? SYNTHETIC_LINKED_BUFFS[buffId];
  if (!buff) return null;
  const active = activeBuffs.find((b) => b.buffId === buffId);
  // `applyGrantedTempHp` syncs `live.hp.temp` to whatever this toggle just
  // changed about `DerivedSheet.hp.grantedTemp` (e.g. entering/ leaving
  // Unchained Rage) — a no-op for every linked buff that doesn't grant temp
  // HP, since its before/after granted totals are both 0.
  const toggle = () =>
    update((d) =>
      applyGrantedTempHp(
        d,
        itemPool ? toggleItemBuff(d, buff, itemPool) : toggleLinkedBuff(d, buff, casterLevel),
        refData,
      ),
    );

  if (active) {
    return (
      <button
        type="button"
        className="res-linked-buff active"
        onClick={toggle}
        title={`Deactivate ${buff.name}`}
      >
        {buff.name} Active ✓
      </button>
    );
  }
  return (
    <button
      type="button"
      className="res-linked-buff"
      onClick={toggle}
      disabled={Boolean(itemPool) && exhausted}
      title={`Activate ${buff.name}`}
    >
      Activate {buff.name}
    </button>
  );
}

/**
 * Activate/deactivate a hand-authored `ToggleBuffOption` with no
 * `RefData.buffs` entry (inquisitor Judgments, skald Inspired Rage — see
 * `DerivedResourcePool.tableOptions`). Same shape/styling as {@link
 * LinkedBuffToggle}, but keyed by `ActiveBuff.effectTag` via `toggleTableBuff`
 * instead of `buffId` via `toggleLinkedBuff` — these options carry their own
 * `changes`/`contextNotes` directly rather than pointing at a vendored buff,
 * so there's no `RefData.buffs` LOOKUP needed here; `refData` is still
 * threaded through to `applyGrantedTempHp`, a no-op today (none of the current
 * table-buff options grant tempHp) but wired the same way as
 * `LinkedBuffToggle` for a future one to work for free.
 */
function TableBuffToggle({
  option,
  refData,
  activeBuffs,
  update,
}: {
  option: ToggleBuffOption;
  refData: RefData;
  activeBuffs: CharacterDoc["live"]["activeBuffs"];
  update: (fn: (d: CharacterDoc) => CharacterDoc) => void;
}) {
  const active = activeBuffs.find((b) => b.effectTag === option.id);
  const toggle = () => update((d) => applyGrantedTempHp(d, toggleTableBuff(d, option), refData));

  if (active) {
    return (
      <button
        type="button"
        className="res-linked-buff active"
        onClick={toggle}
        title={`Deactivate ${option.name}`}
      >
        {option.name} Active ✓
      </button>
    );
  }
  return (
    <button
      type="button"
      className="res-linked-buff"
      onClick={toggle}
      title={`Activate ${option.name}`}
    >
      Activate {option.name}
    </button>
  );
}

/**
 * Brawler's Martial Flexibility: lets the player record which combat feat is
 * currently "borrowed" (PF1 RAW: move/swift/free/immediate action depending on
 * brawler level, lasts 1 minute — the action-type distinction isn't tracked
 * separately, see `live.martialFlexibilityFeatId`'s doc comment). Sits right
 * below the Martial Flexibility resource row. The trigger opens
 * {@link MartialFlexibilityDialog}, a full-screen browsable picker (search +
 * benefit summary + live prereq checklist) restricted to feats tagged Combat
 * and hard-blocked/soft-warned on the SAME prereq logic the builder's feat
 * picker uses (RAW: "the brawler must meet all the feat's prerequisites") —
 * see that dialog's doc comment. A borrowed feat with a modeled STATIC effect
 * in `@pf1/engine` `feat-effects.ts` applies for real (see `collect.ts`'s
 * Martial Flexibility block); this row is the always-honest display layer
 * regardless of whether the numeric effect wired through.
 */
function MartialFlexibilityPicker({
  doc,
  sheet,
  refData,
  update,
}: {
  doc: CharacterDoc;
  sheet: DerivedSheet;
  refData: RefData;
  update: (fn: (d: CharacterDoc) => CharacterDoc) => void;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const borrowedId = doc.live.martialFlexibilityFeatId ?? "";
  const borrowed = borrowedId ? refData.feats[borrowedId] : undefined;

  return (
    <div className="res-sub-row martial-flexibility">
      <div className="res-field-row">
        <span className="res-field-label">Borrowed feat</span>
        <div className="res-btns">
          <button type="button" className="pick-btn" onClick={() => setPickerOpen(true)}>
            {borrowed ? borrowed.name : "Borrow a feat…"}
          </button>
          {borrowed && (
            <button
              type="button"
              className="pick-btn remove"
              onClick={() =>
                update((d) =>
                  dropUnavailableCombatStyles(setMartialFlexibilityFeat(d, null), refData),
                )
              }
            >
              Clear
            </button>
          )}
        </div>
      </div>
      <span className="hint">1 minute, meet its prerequisites</span>
      {borrowed?.description && <FeatureDescription html={borrowed.description} />}
      {pickerOpen && (
        <MartialFlexibilityDialog
          doc={doc}
          sheet={sheet}
          refData={refData}
          borrowedId={borrowedId}
          onSelect={(featId) => {
            // Swapping the borrow can strand the style stance the old feat
            // was holding, so clear it in the same transition.
            update((d) =>
              dropUnavailableCombatStyles(setMartialFlexibilityFeat(d, featId), refData),
            );
            setPickerOpen(false);
          }}
          onClose={() => setPickerOpen(false)}
        />
      )}
    </div>
  );
}

/**
 * Kineticist Elemental Defense: how much of the burn currently held went into
 * the defense rather than a blast. Sits right below the Burn row, the same
 * shape as {@link MentalFocusInvestmentPanel} — both divide one pool by hand.
 *
 * The number field is capped at the burn actually held and at the talent's
 * own RAW ceiling, whichever is lower, because burn spent past either does
 * nothing at all (the engine clamps it too, so this is a courtesy rather than
 * the enforcement). Force Ward's temporary hit points sync into the tracker's
 * pool on change, the same way activating a temp-HP buff does.
 */
function ElementalDefensePanel({
  doc,
  refData,
  burnHeld,
  update,
}: {
  doc: CharacterDoc;
  refData: RefData;
  /** The Burn pool's current `used` count — burn accepted and still held. */
  burnHeld: number;
  update: (fn: (d: CharacterDoc) => CharacterDoc) => void;
}) {
  const level = classFeatureLevel(doc, "kineticist");
  const invested = Math.min(doc.live.kineticistDefenseBurn ?? 0, burnHeld);
  const defense = resolveKineticistDefense(doc.build.kineticistElement, level, {
    burnInvested: invested,
    shroudMode: doc.live.kineticistShroudMode,
  });
  if (!defense) return null;

  const ceiling = Math.min(burnHeld, defense.maxBurnInvested ?? burnHeld);

  return (
    <div className="res-sub-row elemental-defense">
      <div className="res-name">{defense.name}</div>
      <div className="res-detail">{defense.detail}</div>
      <div className="res-field-row">
        <span className="res-field-label">Burn spent here</span>
        <NumberField
          value={invested}
          min={0}
          max={ceiling}
          onCommit={(v) =>
            update((d) =>
              applyGrantedTempHp(d, setKineticistDefenseBurn(d, Math.min(v, ceiling)), refData),
            )
          }
          aria-label="Burn spent here"
        />
        <span className="hint">
          of {burnHeld} held
          {defense.maxBurnInvested !== undefined ? ` · max ${defense.maxBurnInvested}` : ""}
        </span>
      </div>
      {defense.elementTag === "water" && (
        <div className="res-field-row">
          <span className="res-field-label">Shroud shaped as</span>
          <select
            value={doc.live.kineticistShroudMode ?? "armor"}
            onChange={(e) =>
              update((d) => setKineticistShroudMode(d, e.target.value as "armor" | "shield"))
            }
          >
            <option value="armor">Armor bonus</option>
            <option value="shield">Shield bonus</option>
          </select>
        </div>
      )}
      {defense.notes.map((note) => (
        <p key={note} className="hint">
          {note}
        </p>
      ))}
    </div>
  );
}

/**
 * A handful of picked kineticist wild talents are activated abilities that
 * cost burn but grant no permanent bonus a `Change` could target (Kinetic
 * Healer and its Void/Wood Healer counterparts, Kinetic Restoration,
 * Celerity) — before this panel existed, picking one showed up nowhere but
 * the builder, which is exactly the "produces no mechanical effect on the
 * sheet or tracker" complaint the rest of the catalog's `changes[]`-backed
 * entries don't have. Read-only: burn is still spent by hand via the Burn
 * row above, the same way a barbarian tracks her own rage rounds (see
 * `resources.ts`'s doc comment on why linked-buff toggles never auto-drain a
 * pool). See `model/kineticistBuild.ts`'s `kineticUtilityActions` for which
 * talents are covered and why.
 */
function KineticUtilityActionsPanel({
  doc,
  refData,
  sheet,
}: {
  doc: CharacterDoc;
  refData: RefData;
  sheet: DerivedSheet;
}) {
  const actions = kineticUtilityActions(doc, refData, sheet);
  if (actions.length === 0) return null;

  return (
    <div className="res-sub-row kinetic-utility-actions">
      <div className="res-name">Utility talents</div>
      <ul className="loadout-infusion-list">
        {actions.map((action) => (
          <li key={action.id}>
            <b>{action.name}</b>
            <span className="hint">
              {" "}
              ({action.burn} burn) · {action.detail}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Picked phrenic amplifications, listed beside the Phrenic Pool resource row:
 * each is a cast-time rider a psychic pays for out of that pool (see
 * `model/psychicAmplifications.ts`'s `phrenicAmplificationActions`). A flat,
 * parseable cost ("1 point", "2 points") gets a one-click spend button; a
 * variable, conditional, or per-target/per-level cost ("1 or 2 points", "2
 * points per level", ...) lets the player type the amount they're actually
 * paying, since only the rules text below (the same collapsed-description
 * idiom a class feature row uses) says which choice applies. Read-mostly:
 * this is a spend tracker plus reference, not a cast-flow integration —
 * nothing here validates that a typed amount matches a legal option, the
 * same trust the Burn row already extends to a kineticist's own bookkeeping.
 */
function PhrenicAmplificationActionsPanel({
  doc,
  refData,
  left,
  onSpend,
}: {
  doc: CharacterDoc;
  refData: RefData;
  /** Phrenic Pool points currently remaining, from the row above. */
  left: number;
  onSpend: (n: number) => void;
}) {
  const actions = phrenicAmplificationActions(doc, refData);
  if (actions.length === 0) return null;

  return (
    <div className="res-sub-row phrenic-amplification-actions">
      <div className="res-name">Amplifications</div>
      {actions.map((action) => (
        <PhrenicAmplificationActionRow
          key={action.id}
          action={action}
          left={left}
          onSpend={onSpend}
        />
      ))}
    </div>
  );
}

function PhrenicAmplificationActionRow({
  action,
  left,
  onSpend,
}: {
  action: PhrenicAmplificationAction;
  left: number;
  onSpend: (n: number) => void;
}) {
  const [amount, setAmount] = useState(1);
  const flatCost = action.cost !== undefined && action.cost > 0;
  const noCost = action.cost === 0;

  return (
    <div className="res-action-row phrenic-amplification-row">
      <div className="res-action-head">
        <span className="res-action-name">
          {action.name}
          <span className="tag-mystery">{action.tier === "major" ? "Major" : "Amp"}</span>
        </span>
        <div className="res-action-slot">
          {flatCost ? (
            <button
              type="button"
              className="pick-btn"
              disabled={left < (action.cost ?? 0)}
              onClick={() => onSpend(action.cost!)}
              aria-label={`Spend ${action.cost} ${action.cost === 1 ? "point" : "points"} on ${action.name}`}
            >
              Spend {action.cost} {action.cost === 1 ? "point" : "points"}
            </button>
          ) : noCost ? (
            <span className="res-sub">no cost</span>
          ) : (
            <>
              <NumberField
                value={amount}
                min={1}
                max={Math.max(left, 1)}
                size={2}
                onCommit={setAmount}
                aria-label={`${action.name} points to spend`}
              />
              <button
                type="button"
                className="pick-btn"
                disabled={left < amount}
                onClick={() => onSpend(amount)}
                aria-label={`Spend ${action.name}`}
              >
                Spend
              </button>
            </>
          )}
        </div>
      </div>
      <div className="res-detail">
        {action.costLabel}: {action.summary}
      </div>
      {action.description ? <FeatureDescription html={action.description} /> : null}
    </div>
  );
}

/**
 * Picked arcanist exploits, listed beside the Arcane Reservoir resource row.
 * All but a handful of the 73 published exploits are activated abilities that
 * spend a reservoir point and leave nothing behind for a `Change` to target,
 * so before this panel they lived only in the builder and the collapsed
 * class-features reference: a player who took Dimensional Slide had to
 * remember it unaided and work out its distance by hand. This row is the same
 * "actions hang off the pool they spend" shape `KineticUtilityActionsPanel`
 * and `PhrenicAmplificationActionsPanel` already use, plus the one number
 * each exploit scales (resolved at the character's level by
 * `model/arcanistExploits.ts`'s `arcanistExploitActions`).
 *
 * A flat cost gets a one-click spend; a variable one ("1 or more points")
 * lets the player type what they're actually paying, the same trust the
 * Phrenic Pool row extends. An exploit that also carries a lasting effect
 * (`arcane-spends.ts`'s `spendToggle`) points at its toggle on the row above
 * rather than offering a second, divergent way to pay for the same thing.
 */
function ArcanistExploitActionsPanel({
  doc,
  refData,
  sheet,
  left,
  onSpend,
}: {
  doc: CharacterDoc;
  refData: RefData;
  sheet: DerivedSheet;
  /** Arcane Reservoir points currently remaining, from the row above. */
  left: number;
  onSpend: (n: number) => void;
}) {
  const actions = arcanistExploitActions(doc, refData, sheet);
  if (actions.length === 0) return null;

  return (
    <div className="res-sub-row arcanist-exploit-actions">
      <div className="res-name">Exploits</div>
      {actions.map((action) => (
        <ArcanistExploitActionRow key={action.id} action={action} left={left} onSpend={onSpend} />
      ))}
    </div>
  );
}

function ArcanistExploitActionRow({
  action,
  left,
  onSpend,
}: {
  action: ArcanistExploitAction;
  left: number;
  onSpend: (n: number) => void;
}) {
  const [amount, setAmount] = useState(1);
  const flatCost = action.cost !== undefined && action.cost > 0;
  const noCost = action.cost === 0;
  // The cost belongs to whichever control states it: a flat cost is already on
  // the spend button, and a zero-cost exploit's label sits where that button
  // would be. Only a variable cost ("1 or more points") has nowhere else to
  // appear, since its button reads a bare "Spend".
  const meta = [action.action, flatCost || noCost ? undefined : action.costLabel]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="res-action-row arcanist-exploit-row">
      <div className="res-action-head">
        <span className="res-action-name">
          {action.name}
          {action.category ? <span className="tag-mystery">Greater</span> : null}
          {action.scaleValue ? (
            <span className="exploit-scale">
              {action.scaleLabel} <b>{action.scaleValue}</b>
            </span>
          ) : null}
        </span>
        <div className="res-action-slot">
          {flatCost ? (
            <button
              type="button"
              className="pick-btn"
              disabled={left < (action.cost ?? 0)}
              onClick={() => onSpend(action.cost!)}
              aria-label={`Spend ${action.cost} ${action.cost === 1 ? "point" : "points"} on ${action.name}`}
            >
              Spend {action.cost} {action.cost === 1 ? "point" : "points"}
            </button>
          ) : noCost ? (
            <span className="res-sub">{action.costLabel}</span>
          ) : (
            <>
              <NumberField
                value={amount}
                min={1}
                max={Math.max(left, 1)}
                size={2}
                onCommit={setAmount}
                aria-label={`${action.name} points to spend`}
              />
              <button
                type="button"
                className="pick-btn"
                disabled={left < amount}
                onClick={() => onSpend(amount)}
                aria-label={`Spend ${action.name}`}
              >
                Spend
              </button>
            </>
          )}
        </div>
      </div>
      <div className="res-detail">
        {meta ? `${meta}: ` : ""}
        {action.summary}
      </div>
      {action.hasToggle ? (
        <div className="res-detail">Its lasting effect toggles on the reservoir row above.</div>
      ) : null}
      {action.description ? <FeatureDescription html={action.description} /> : null}
    </div>
  );
}

/**
 * Occultist Mental Focus investment: once-per-day division of the Mental Focus
 * pool among known implements (`live.occultistFocusInvested` — see that
 * field's schema doc comment for why this is `live.*`, not a `build.*` pick,
 * and why `model/rest.ts`'s `restNewDay` deliberately leaves it untouched).
 * Sits right below the Mental Focus resource row; only schools currently known
 * (`build.occultistImplements`) get a number input. Transmutation's Physical
 * Enhancement resonant power additionally exposes an ability-score radio group
 * (`live.occultistPhysicalEnhancementAbility`), shown once 3+ focus is
 * invested there (below that, the power grants no bonus at all — see
 * `@pf1/engine` `occultist-implements.ts`'s `cappedFocusBonus`). The
 * total-invested-vs-pool-max comparison is a soft hint only, never blocking
 * (same posture as every other budget in this app).
 */
function MentalFocusInvestmentPanel({
  doc,
  pool,
  update,
}: {
  doc: CharacterDoc;
  pool: DerivedResourcePool;
  update: (fn: (d: CharacterDoc) => CharacterDoc) => void;
}) {
  const knownTags = knownOccultistSchoolTags(doc);
  if (knownTags.length === 0) return null;

  const total = totalOccultistFocusInvested(doc);
  const over = total > pool.max;
  const transmutationInvested = doc.live.occultistFocusInvested?.["transmutation"] ?? 0;
  const physicalAbility = doc.live.occultistPhysicalEnhancementAbility ?? "str";

  return (
    <div className="res-sub-row mental-focus-investment">
      <label className="hint">
        Focus invested per implement{" "}
        <span className={over ? "hint warn-over" : "hint"}>
          ({total} / {pool.max})
        </span>
      </label>
      {knownTags.map((tag) => {
        const school = OCCULTIST_SCHOOLS[tag];
        if (!school) return null;
        const invested = doc.live.occultistFocusInvested?.[tag] ?? 0;
        return (
          <div key={tag} className="res-field-row">
            <span className="res-field-label">{school.name}</span>
            <NumberField
              value={invested}
              min={0}
              onCommit={(v) => update((d) => setOccultistFocusInvested(d, tag, v))}
              aria-label={`${school.name} focus invested`}
            />
          </div>
        );
      })}
      {knownTags.includes("transmutation") && transmutationInvested >= 3 && (
        <div className="res-field-row">
          <span className="res-field-label">Physical Enhancement targets</span>
          <select
            value={physicalAbility}
            onChange={(e) =>
              update((d) => setOccultistPhysicalEnhancementAbility(d, e.target.value as AbilityId))
            }
          >
            {OCCULTIST_PHYSICAL_ABILITIES.map((a) => (
              <option key={a} value={a}>
                {a.toUpperCase()}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}
