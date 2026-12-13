/**
 * The controls a single prepared/known spell row carries, shared by all three
 * caster views: the metamagic attach/detach popover (and the free-application
 * accounting behind it), the buff toggle, and the spontaneous-conversion menu.
 *
 * These live together because they are the parts the three views actually have
 * in common. The views themselves diverge almost completely below the row.
 */

import { useMemo } from "react";

import { metamagicDef, type MetamagicDef } from "@pf1/engine";
import type { AppliedMetamagic, Buff, CharacterDoc, RefData, Spell } from "@pf1/schema";

import { addBuff, makeActiveBuff, removeBuff, suggestRounds } from "../../../model/buffs.js";
import {
  castPreparedAsConversion,
  spontaneousConversionOptions,
} from "../../../model/preparedSpells.js";
import {
  type FreeMetamagicPlan,
  type FreeMetamagicSource,
  NO_FREE_METAMAGIC,
  pluralUnit,
} from "../../../model/freeMetamagic.js";
import {
  appliedMetamagicIncrease,
  type MetamagicDiscount,
  metamagicSlotIncrease,
  NO_METAMAGIC_DISCOUNT,
} from "../../../model/metamagic.js";
import { buffsForSpell } from "../../../model/spellBuffs.js";
import type { GroupableRow } from "../../../model/spellRows.js";
import { showToast } from "../../../state/toast.js";
import type { UpdateOptions } from "../../../state/useCharacter.js";
import type { BuilderProps } from "../../builder/types.js";
import { TipButton } from "../../InfoTip.js";

export interface PreparedRow extends GroupableRow {
  /** Index into `doc.live.spells.prepared` (stable within this render). */
  index: number;
  /**
   * Normal-slot cost of this instance: 1 normally, 2 when the spell is one of
   * the wizard's chosen opposition schools (see `oppositionCost`). 1 for every
   * non-wizard caster (no `wizardOppositionSchools` set).
   */
  cost: number;
  /** The spell's own (base) level, before any metamagic slot bump. */
  baseLevel: number;
  /** Metamagic applied to this instance; empty for an unmodified spell. */
  metamagic: AppliedMetamagic[];
  /** Always-on metamagic cost discount for this spell (see `metamagicDiscountFor`). */
  discount: MetamagicDiscount;
  /** Free-application state for this instance (see `model/freeMetamagic.ts`). */
  freePlan: FreeMetamagicPlan;
  /** Metamagic Domain Secret permanently applies to this spell, attachable even unowned. */
  permanentDefs: MetamagicDef[];
}

// ---------------------------------------------------------------------------
// Metamagic attach control.
// ---------------------------------------------------------------------------

/**
 * Cast-button tooltip naming what an engaged free application also spends.
 * `fallback` is the title when nothing is engaged (the ordinary paid wording,
 * which differs between the two panels); `slotClause` is the slot the click
 * itself costs, for the spontaneous panel (a prepared row's slot was already
 * spent at preparation time).
 */
export function freeMetamagicCastTitle(
  spellName: string,
  plan: FreeMetamagicPlan,
  fallback: string | undefined,
  slotClause?: string,
): string | undefined {
  const engaged = plan.offers.filter((o) => o.engaged && o.cost !== null);
  if (engaged.length === 0) return fallback;
  const spends = engaged.map((o) => `${o.cost} ${pluralUnit(o.source, o.cost!)}`);
  return `Cast ${spellName} with metamagic via ${engaged
    .map((o) => o.source.label)
    .join(" and ")} (spend ${[...(slotClause ? [slotClause] : []), ...spends].join(" and ")})`;
}

/** One attachable metamagic chip on a spell row. */
export interface MetamagicChip {
  def: MetamagicDef;
  /**
   * Set when the character does NOT own the feat and only a free-application
   * source names it (a magus arcana, Guiding Star, Mimic Metamagic). Such a
   * chip can only be attached while that source is armed — there is no paid
   * path for a feat you don't have.
   */
  grantedBy?: FreeMetamagicSource;
  /** Domain Secret's permanent application: always attachable, always free. */
  permanent?: boolean;
}

/**
 * The chip list for one spell row: the owned metamagic feats, plus any a free
 * source names that the character doesn't own, plus the spell's own Domain
 * Secret feats. Deduped by slug (an owned feat that a source also names stays
 * a plain chip) and sorted by name.
 */
export function metamagicChips(
  owned: MetamagicDef[],
  granted: ReadonlyMap<string, FreeMetamagicSource>,
  permanent: MetamagicDef[],
): MetamagicChip[] {
  const bySlug = new Map<string, MetamagicChip>();
  for (const def of owned) bySlug.set(def.slug, { def });
  for (const [slug, source] of granted) {
    if (bySlug.has(slug)) continue;
    const def = metamagicDef(slug);
    if (def) bySlug.set(slug, { def, grantedBy: source });
  }
  for (const def of permanent) bySlug.set(def.slug, { def, permanent: true });
  return [...bySlug.values()].sort((a, b) => a.def.name.localeCompare(b.def.name));
}

/**
 * The per-prepared-instance metamagic picker: a collapsible chip list of the
 * attachable metamagic feats, each toggling on/off for this instance. Variable
 * feats (Reach/Heighten) expose a small level selector when active. A feat is
 * disabled when applying it (or raising a variable feat's level) would push
 * the spell's slot level past `maxSlotLevel` (the caster's highest slot). Only
 * rendered when at least one feat is attachable.
 *
 * `discount` is the spell's always-on metamagic cost reduction (Magical
 * Lineage and kin, see `metamagicDiscountFor`): it comes off the summed
 * increase (never below 0) in every slot computation here, and is surfaced as
 * a note line so the cheaper cost is visible rather than silently different.
 *
 * `plan` is the row's free-application state (see `model/freeMetamagic.ts`):
 * one "Free via <ability>" chip per source the caster has. While a source is
 * armed, the feats it covers are re-gated by the ability's own constraint
 * instead of the paid slot math (the paid cap can be stricter than the ability
 * allows, e.g. Meta-Rage empowering a spell the bloodrager has no higher slot
 * for) and ignore `discount` (no double-dip: with no higher slot consumed
 * there is nothing for the trait to reduce). Domain Secret's permanent feats
 * are free with nothing to arm. A source that waives only the casting time
 * (Metamagic Adept, Metamixing) reads "No added time via"; arming it leaves
 * every slot cap alone.
 */
export function MetamagicControl({
  chips,
  applied,
  baseLevel,
  maxSlotLevel,
  discount = NO_METAMAGIC_DISCOUNT,
  plan = NO_FREE_METAMAGIC,
  onToggleFree,
  onToggle,
  onSetLevels,
}: {
  chips: MetamagicChip[];
  applied: AppliedMetamagic[];
  baseLevel: number;
  maxSlotLevel: number;
  discount?: MetamagicDiscount;
  plan?: FreeMetamagicPlan;
  onToggleFree?: (sourceId: string) => void;
  onToggle: (slug: string) => void;
  onSetLevels: (slug: string, levels: number) => void;
}) {
  if (chips.length === 0) return null;
  const appliedBySlug = new Map(applied.map((a) => [a.slug, a]));
  // Only the feats nobody is covering still cost slot levels, so the cap math
  // below prices an addition against those alone.
  const paidApplied = applied.filter((a) => !plan.waived.has(a.slug));
  const currentIncrease = metamagicSlotIncrease(paidApplied);
  const activeCount = applied.length;
  // Slot level once the discount is taken off a total increase (floor: the
  // spell's own level — the total increase never goes below 0).
  const slotFor = (increase: number) => baseLevel + Math.max(0, increase - discount.amount);
  // The armed slot waiver that would cover a given feat, if any — an armed
  // source with no named feat list covers whatever single feat the cast applies.
  const armedFor = (slug: string): FreeMetamagicSource | undefined =>
    plan.offers.find(
      (o) => o.armed && o.source.waivesSlot && (o.source.featSlugs?.has(slug) ?? true),
    )?.source;
  return (
    <details className="prep-metamagic">
      <summary className="prep-metamagic-summary">
        Metamagic{activeCount > 0 ? ` (${activeCount})` : ""}
      </summary>
      {discount.amount > 0 && (
        <p className="hint prep-metamagic-discount">
          {discount.labels.join(" and ")}: metamagic on this spell costs {discount.amount} slot{" "}
          {discount.amount === 1 ? "level" : "levels"} less (never below level {baseLevel}).
        </p>
      )}
      <FreeMetamagicOffers plan={plan} onToggleFree={onToggleFree} pickBelow />
      <div className="prep-metamagic-list">
        {chips.map(({ def, grantedBy, permanent }) => {
          const active = appliedBySlug.get(def.slug);
          const isActive = active !== undefined;
          const thisIncrease = isActive ? appliedMetamagicIncrease(active) : def.slotIncrease;
          const otherIncrease =
            currentIncrease - (isActive && !plan.waived.has(def.slug) ? thisIncrease : 0);
          // A permanent (Domain Secret) feat is always free; otherwise a feat
          // is free exactly while a source that covers it is armed.
          const freeSource = permanent ? undefined : armedFor(def.slug);
          const isFree = permanent === true || freeSource !== undefined;
          // Adding a (default) increment must keep the slot level within
          // reach — or, when the addition is free, within the covering
          // ability's own cap (none for Meta-Rage or the once-a-day grants;
          // the modified-level cap for Metamagic Mastery and Mimic Metamagic,
          // neither of which ever sees the trait discount).
          const needsArming = grantedBy !== undefined && !isFree;
          const wouldExceed =
            needsArming ||
            (isFree
              ? !isActive &&
                (freeSource?.capsAtMaxSlot ?? false) &&
                baseLevel + def.slotIncrease > maxSlotLevel
              : !isActive && slotFor(otherIncrease + def.slotIncrease) > maxSlotLevel);
          // For a variable feat, how high its own level may go before the slot
          // would overflow (also capped by the feat's own `maxIncrease`). The
          // discount widens the room by its amount. A free application no
          // longer binds to the paid slot math; Heighten past 9th is
          // meaningless, so 9 is the uncapped ceiling.
          const roomForVariable = isFree
            ? (freeSource?.capsAtMaxSlot ? maxSlotLevel : 9) - baseLevel
            : maxSlotLevel - baseLevel - otherIncrease + discount.amount;
          const variableMax = Math.min(def.maxIncrease ?? roomForVariable, roomForVariable);

          return (
            <div key={def.slug} className="prep-metamagic-item">
              <button
                type="button"
                className={`mm-chip${isActive ? " is-active" : ""}${isFree ? " mm-chip-granted" : ""}`}
                aria-pressed={isActive}
                disabled={wouldExceed}
                title={
                  needsArming
                    ? `${def.name} comes from ${grantedBy.label}: turn that on above to apply it.`
                    : wouldExceed
                      ? isFree
                        ? `Applying ${def.name} would make the spell level ${baseLevel + def.slotIncrease}, above your highest castable level (${maxSlotLevel}).`
                        : `Applying ${def.name} would need a level-${slotFor(otherIncrease + def.slotIncrease)} slot, beyond your highest (level ${maxSlotLevel}).`
                      : permanent
                        ? `${def.name} is permanently applied to this spell by Domain Secret, at no change to its level.`
                        : def.note
                }
                onClick={() => onToggle(def.slug)}
              >
                {def.name}
                {/* A feat only a free source offers never costs slot levels,
                    so it carries no "+N" whether or not that source is armed. */}
                {def.variable || isFree || grantedBy !== undefined ? "" : ` +${def.slotIncrease}`}
              </button>
              {isActive && def.variable && variableMax >= 1 && (
                <label className="mm-levels">
                  <span className="mm-levels-label">+</span>
                  <select
                    className="mm-levels-select"
                    value={appliedMetamagicIncrease(active)}
                    aria-label={`${def.name} level increase`}
                    onChange={(e) => onSetLevels(def.slug, Number(e.currentTarget.value))}
                  >
                    {Array.from({ length: variableMax }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          );
        })}
      </div>
    </details>
  );
}

/**
 * One "Free via <ability>" chip per free-application source with uses left (or
 * armed). Shared by the metamagic picker (`pickBelow`, where the feats to pick
 * are right beneath) and by the Cast view, which has no picker and so offers
 * the chip alone.
 */
export function FreeMetamagicOffers({
  plan,
  onToggleFree,
  pickBelow = false,
}: {
  plan: FreeMetamagicPlan;
  onToggleFree?: (sourceId: string) => void;
  pickBelow?: boolean;
}) {
  const visibleOffers = plan.offers.filter((o) => o.remaining > 0 || o.armed);
  return (
    <>
      {visibleOffers.map((offer) => (
        <div key={offer.source.id} className="prep-metamagic-free">
          <button
            type="button"
            className={`mm-chip mm-chip-free${offer.armed ? " is-active" : ""}`}
            aria-pressed={offer.armed}
            title={offer.source.note}
            onClick={() => onToggleFree?.(offer.source.id)}
          >
            {offer.source.waivesSlot ? "Free" : "No added time"} via {offer.source.label}
            {offer.cost !== null && ` (${offer.cost} ${pluralUnit(offer.source, offer.cost)})`}
          </button>
          <span className="hint mm-free-remaining">
            {offer.remaining} {pluralUnit(offer.source, offer.remaining)} left
          </span>
          {offer.armed && offer.blocked && <p className="hint mm-free-note">{offer.blocked}</p>}
          {pickBelow && offer.armed && !offer.blocked && offer.cost === null && (
            <p className="hint mm-free-note">
              {offer.source.featSlugs
                ? `Pick ${[...offer.source.featSlugs]
                    .map((s) => metamagicDef(s)?.name ?? s)
                    .join(" or ")} below to apply it free.`
                : offer.source.waivesSlot
                  ? "Pick one metamagic feat below to apply it free."
                  : "Pick one metamagic feat below to cast it with no added time."}
            </p>
          )}
        </div>
      ))}
    </>
  );
}

/** Display name of each applied metamagic feat, with a variable feat's chosen levels. */
export function metamagicNames(applied: readonly AppliedMetamagic[]): string {
  return applied
    .map((a) => {
      const name = metamagicDef(a.slug)?.name ?? a.slug;
      return a.levels === undefined ? name : `${name} +${a.levels}`;
    })
    .join(", ");
}

// ---------------------------------------------------------------------------
// Apply-as-buff — one-click activation of a buff-spell's mechanical effect.
// ---------------------------------------------------------------------------

/**
 * "Cast on self" beside a prepared or known spell's own Cast button. It spends
 * the same slot the row's Cast button would (`onCast`, the exact transform
 * Cast runs) AND applies the buff on yourself; Cast stays for casting on
 * someone else (slot only, no self-buff). When a tap would spend nothing more
 * (an at-will cantrip, or a prepared spell already cast) the button reads
 * "Apply" instead. An active buff reads "End buff": it removes the effect but
 * never refunds the slot, because the spell was still cast.
 *
 * Only rendered when the spell maps to a compendium buff (see
 * `model/spellBuffs.ts`); a spell with several variants (Resist Energy's energy
 * types, Prayer) opens a small chooser. Active state mirrors `live.activeBuffs`.
 *
 * The Items panel reuses it for a potion, scroll, or wand, whose cost is the
 * item rather than a slot: `wording` and `logAs` say so.
 */
export function ApplyBuffButton({
  spell,
  refData,
  doc,
  update,
  casterLevel,
  onCast,
  spends = true,
  castExhausted = false,
  wording = SPELL_WORDING,
  logAs,
}: {
  spell: Spell;
  refData: RefData;
  doc: BuilderProps["doc"];
  update: BuilderProps["update"];
  casterLevel: number;
  /** Spend a slot for this row — the exact transform its Cast button runs. */
  onCast: (d: CharacterDoc) => CharacterDoc;
  /** False when `onCast` would spend nothing more (a cantrip, or a spell already cast). */
  spends?: boolean;
  /** No slot left to cast: applying (but not ending) is blocked. */
  castExhausted?: boolean;
  wording?: ApplyBuffWording;
  /** The session-log line for applying `buff`, when the default description won't do. */
  logAs?: (buff: Buff, rounds: number | undefined) => UpdateOptions["logAs"];
}) {
  const buffs = useMemo(() => buffsForSpell(spell, refData), [spell, refData]);
  if (buffs.length === 0) return null;

  const subject = wording.subject ?? spell.name;
  const applyLabel = spends ? `${wording.verb} on self` : "Apply";
  const blocked = spends && castExhausted;
  const activeByBuffId = new Map(
    doc.live.activeBuffs
      .filter((b) => b.buffId !== undefined)
      .map((b) => [b.buffId as string, b] as const),
  );

  // Apply = cast on self: spend a slot, then add the buff. End = remove only
  // (the spell was still cast, so the slot stays spent).
  const apply = (buff: Buff) => {
    const remainingRounds = suggestRounds(buff, casterLevel);
    update(
      (d) =>
        addBuff(spends ? onCast(d) : d, makeActiveBuff(buff, { casterLevel, remainingRounds })),
      {
        logAs: logAs?.(buff, remainingRounds),
      },
    );
  };
  const end = (instanceId: string) => update((d) => removeBuff(d, instanceId));

  if (buffs.length === 1) {
    const buff = buffs[0]!;
    const active = activeByBuffId.get(buff.id);
    return (
      <TipButton
        className={`pick-btn buff-apply${active ? " is-active" : ""}`}
        aria-label={active ? `End buff: ${subject}` : `${applyLabel}: ${subject}`}
        disabled={active === undefined && blocked}
        disabledReason={wording.exhausted}
        title={
          active
            ? `${buff.name} is active: ends it (${wording.kept})`
            : spends
              ? `${wording.verb} ${subject} on yourself: ${wording.cost} and applies ${buff.name}`
              : `Applies ${buff.name}; spends nothing more`
        }
        onClick={() => (active ? end(active.instanceId) : apply(buff))}
      >
        {active ? "End buff" : applyLabel}
      </TipButton>
    );
  }

  const activeCount = buffs.filter((b) => activeByBuffId.has(b.id)).length;
  return (
    <details className="buff-apply-menu">
      <summary
        className={`pick-btn buff-apply${activeCount > 0 ? " is-active" : ""}`}
        aria-label={`${activeCount > 0 ? `Active (${activeCount})` : applyLabel}: ${subject}, choose a variant`}
        title={
          spends
            ? `${wording.verb} ${subject} on yourself: ${wording.cost}. Choose a variant.`
            : `Applies a variant of ${subject}; spends nothing more`
        }
      >
        {activeCount > 0 ? `✓ Active (${activeCount})` : `${applyLabel}…`}
      </summary>
      <div className="buff-apply-list">
        <p className="hint buff-apply-hint">
          {spends ? `${wording.verb} on self (${wording.cost})` : "Apply (spends nothing more)"}
        </p>
        {buffs.map((buff) => {
          const active = activeByBuffId.get(buff.id);
          return (
            <button
              key={buff.id}
              type="button"
              className={`buff-apply-item${active ? " is-active" : ""}`}
              aria-label={
                active
                  ? `End buff: ${buff.name} (${subject})`
                  : `${applyLabel}: ${buff.name} (${subject})`
              }
              disabled={active === undefined && blocked}
              onClick={() => (active ? end(active.instanceId) : apply(buff))}
            >
              {active ? `End ${buff.name}` : buff.name}
            </button>
          );
        })}
      </div>
    </details>
  );
}

/** Copy for {@link ApplyBuffButton}, which differs by what applying costs. */
export interface ApplyBuffWording {
  /** "Cast" or "Use": the button reads "{verb} on self". */
  verb: string;
  /** What applying spends, finishing "{verb} X on yourself: ___ and applies Y". */
  cost: string;
  /** What stays spent when the buff is ended. */
  kept: string;
  /** The accessible name's subject when it isn't the spell (a potion, a wand). */
  subject?: string;
  exhausted: string;
}

const SPELL_WORDING: ApplyBuffWording = {
  verb: "Cast",
  cost: "spends a slot",
  kept: "you still cast the spell",
  exhausted: "No slot left to cast this.",
};

// ---------------------------------------------------------------------------
// Spontaneous conversion — cleric cure/inflict, druid summon nature's ally.
// ---------------------------------------------------------------------------

/**
 * "Cast as cure/inflict…" / "Cast as Summon Nature's Ally…" on a ready
 * (un-expended) prepared spell — PF1's Spontaneous Casting exception (CRB
 * p.40-41/51): lose THIS prepared spell to cast one of these instead, of the
 * same level or lower. Only rendered when
 * `spontaneousConversionOptions` has candidates (i.e. `casterTag` is cleric
 * or druid AND at least one substitute spell exists at this slot's level or
 * below — always true once any level ≥1 slot exists, since Cure/Inflict
 * Light Wounds and Summon Nature's Ally I are both 1st level). Spends the
 * SAME slot the row's own Cast button would (`castPreparedAsConversion` is a
 * thin alias for `setExpendedAt`) — the doc never records which substitute
 * was cast, only that the slot was spent, so the toast is the only record.
 */
export function ConversionCastMenu({
  doc,
  refData,
  update,
  casterTag,
  index,
  maxLevel,
  spellName,
}: {
  doc: CharacterDoc;
  refData: RefData;
  update: BuilderProps["update"];
  casterTag: string;
  index: number;
  maxLevel: number;
  /** The prepared spell this menu would replace, for its accessible name. */
  spellName: string;
}) {
  const options = useMemo(
    () => spontaneousConversionOptions(doc, refData, casterTag, maxLevel),
    [doc, refData, casterTag, maxLevel],
  );
  if (options.length === 0) return null;
  const summaryLabel = casterTag === "druid" ? "⇄ Summon" : "⇄ Cure/Inflict";
  const menuLabel =
    casterTag === "druid" ? "Cast as Summon Nature's Ally…" : "Cast as cure/inflict…";

  return (
    <details className="conversion-cast-menu">
      <summary
        className="pick-btn conversion-cast-summary"
        aria-label={`${summaryLabel.replace("⇄ ", "")} for ${spellName}`}
        title="Spontaneous Casting exception: lose this prepared spell to cast one of these instead, of the same level or lower."
      >
        {summaryLabel}
      </summary>
      <div className="conversion-cast-list">
        <p className="hint conversion-cast-hint">{menuLabel}</p>
        {options.map((opt) => (
          <button
            key={`${opt.kind}:${opt.id}`}
            type="button"
            className="pick-btn add conversion-cast-item"
            onClick={() => {
              update((d) => castPreparedAsConversion(d, index));
              showToast({ message: `Cast ${opt.name} instead (spontaneous conversion)` });
            }}
          >
            {opt.name} <span className="hint">L{opt.level}</span>
          </button>
        ))}
      </div>
    </details>
  );
}

// ---------------------------------------------------------------------------
// Domain slots — bonus prepared slots for a cleric with chosen domains.
// ---------------------------------------------------------------------------
