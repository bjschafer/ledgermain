/**
 * Derive limited-use resource pools (e.g. Rage rounds/day, Channel Energy uses)
 * from a character's granted class features. Each feature that carries a
 * `uses.maxFormula` becomes a suggested pool whose maximum is the formula
 * evaluated against that class's roll-data context.
 *
 * What this CANNOT derive (documented limitation): the vendored data slice does
 * not include item charge counts, so item charges are tracked as manual pools by
 * the tracker UI. Spell slots are handled separately — the web app composes the
 * engine's hardcoded spells-per-day table (`baseSpellsPerDay` in `tables.ts`)
 * with ability bonus spells in its prepared-spells panel.
 *
 * Each pool also exposes `linkedBuffIds` (the `ClassFeature.grantsBuffs`
 * field) — buffs the pool's power can activate, resolved against
 * `refData.buffs`. Deliberately does NOT drain the pool's
 * uses when a linked buff is toggled: a barbarian's player counts their own
 * rage rounds, and coupling "buff active" to "1 use spent" would be wrong
 * more often than right (a round of rage maintained ≠ a "use" in the pool's
 * per-day accounting once uses are tracked in rounds already, and nothing
 * here knows how many rounds a buff toggle will actually last). Toggling is
 * purely a shortcut into `model/buffs.ts`'s normal buff add/remove — exactly
 * as if the player had added the buff by hand from the Buffs panel.
 *
 * Feats can carry their own `uses.maxFormula` too (Combat Reflexes'
 * AoOs/round, Alignment Channel's uses/day, ...) — `deriveFeatResourcePools`
 * scans `doc.build.feats` for these after the class-feature loop above and
 * folds them into the same returned list, evaluated against the
 * character-level roll data rather than a granting class's contextual one
 * (feats have no "granting class").
 *
 * Alternate racial traits can meter a benefit the same way (Sylph's Storm in
 * the Blood: 2 hp of fast healing per level per day) —
 * `deriveRacialTraitResourcePools` folds those in off the hand-authored
 * `AlternateRacialTrait.resourcePool`, and
 * `deriveVendoredRacialTraitResourcePools` off `RacialTrait.uses` for the
 * vendored catalog (heritage spell-like abilities, mostly).
 *
 * Character traits meter the same way off `Trait.uses` (~290 of the 1,998
 * vendored campaign/faction traits, e.g. "A Sure Thing") —
 * `deriveTraitResourcePools` scans `doc.build.traits`, resolved through
 * `resolveTraitDef` so a hand-authored trait id (never carries `uses`) is a
 * cheap no-op rather than a special case.
 */

import type {
  CharacterDoc,
  ClassFeature,
  DerivedAbilityDC,
  FeatureAction,
  RefData,
} from "@pf1/schema";

import { collectGrantedFeatures, isPsychokinetcist, type GrantedFeature } from "./archetypes.js";
import {
  ARCANE_POOL_DETAIL,
  ARCANE_RESERVOIR_DETAIL,
  arcanePoolToggleOptions,
  arcaneReservoirToggleOptions,
} from "./arcane-spends.js";
import { BLOODRAGE_BUFF_ID } from "./bloodrage.js";
import {
  CHANNEL_PRESTIGE_GRANTS,
  channelStackingLevels,
  channelVariantFor,
  deathSlayerLevels,
  hasBaseChannelClass,
  type ChannelVariantDef,
} from "./channel-variants.js";
import { COGNATOGEN_BUFF_IDS, COGNATOGEN_DISCOVERY_ID } from "./cognatogen.js";
import { characterFreeMetamagicGrants, freeMetamagicGrantPoolId } from "./free-metamagic-grants.js";
import { RASUGEN_BUFF_ID } from "./rasugen.js";
import { characterFeatSlugs, FEAT_POOL_EFFECTS } from "./feat-effects.js";
import { formatDiceFormula, tryEvaluateFormula, type RollData } from "./formula.js";
import {
  BARDIC_PERFORMANCE_DETAIL,
  bardicPerformanceToggleOptions,
  bardVariantRemovesInspireCourage,
} from "./bardic-performances.js";
import {
  GRIT_DETAIL,
  gritToggleOptions,
  PANACHE_DETAIL,
  panacheToggleOptions,
} from "./grit-panache-spends.js";
import { judgmentPoolDetail, judgmentToggleOptions } from "./judgments.js";
import { KI_POOL_DETAIL, kiSpendToggleOptions } from "./ki-spends.js";
import { MENTAL_FOCUS_DETAIL, mentalFocusToggleOptions } from "./mental-focus-spends.js";
import { ITEM_ACTIVATIONS, itemActivationPoolId } from "./item-activations.js";
import { perDayActivationToggleOptions } from "./per-day-activations/index.js";
import { PSYCHIC_DISCIPLINES } from "./psychic-disciplines.js";
import { RACIAL_TRAITS } from "./racial-traits.js";
import { RAGING_SONG_DETAIL, ragingSongToggleOptions } from "./raging-song.js";
import { resourceTagSlug } from "./resource-tag.js";
import { deriveSlaResourcePools } from "./spell-like-abilities/index.js";
import { SACRED_WEAPON_DETAIL, sacredWeaponToggleOptions } from "./sacred-weapon-spends.js";
import { buildRollData, type AbilityView } from "./rolldata.js";
import {
  bombDamageDetail,
  burnDetailLabel,
  mindBurnDetailLabel,
  smiteEvilDetail,
  smiteEvilLabel,
  smiteGoodLabel,
} from "./tables.js";
import type { ToggleBuffOption } from "./toggle-buffs.js";
import { resolveTraitDef } from "./traits.js";
import { classFeatureLevel } from "./class-feature-level.js";

/**
 * Matches a vendored Channel Energy class feature by name (cleric's own
 * "Channel Energy", paladin's "Channel Positive Energy", warpriest's "Channel
 * Energy (WAR)", antipaladin's "Channel Negative Energy") — mirrors
 * `ability-dcs.ts`'s `channelInstances` regex of the same shape, duplicated
 * here rather than imported since this module has no other dependency on
 * that one and the vendored data carries no shared `tag` across the four
 * (confirmed against the pinned slice: only the cleric's entry has
 * `tag: "channelEnergy"`, the other three have none).
 */
const CHANNEL_ENERGY_NAME_RE = /^Channel (Energy|Positive Energy|Negative Energy)( \(WAR\))?$/;

/**
 * `[]` -> `undefined` for a pool's `tableOptions` — an empty toggle table
 * (a pool-spend factory whose content isn't wired for this character, or
 * hasn't landed yet at all — see ki-spends.ts/arcane-spends.ts/
 * grit-panache-spends.ts/sacred-weapon-spends.ts/mental-focus-spends.ts)
 * must stay `undefined` rather than `[]`, so the tracker's resources panel
 * never renders an empty toggle section for it.
 */
function emptyToUndefined<T>(options: T[]): T[] | undefined {
  return options.length > 0 ? options : undefined;
}

/**
 * The two other vendored pool features whose `detail` carries a save DC, each
 * mapping 1:1 onto an `ability-dcs.ts` family by exact feature name. Stunning
 * Fist's mapping matters even without a modifier: its vendored `dcFormula` is
 * monk-level-scoped, while the CRB feat text (and the `stunningFist` family)
 * keys the DC off total character level, so a multiclass monk's pool line
 * would otherwise under-DC. Quivering Palm's vendored formula agrees with the
 * family's base; its mapping only carries `abilityDC.quiveringPalm` modifiers.
 */
const POOL_FAMILY_BY_FEATURE_NAME: Readonly<Record<string, string>> = {
  "Stunning Fist": "stunningFist",
  "Quivering Palm": "quiveringPalm",
};

/**
 * Hand-authored `uses.maxFormula` for features whose vendored (or hand-
 * authored `data-pipeline` supplement) entry describes a rounds/uses-per-day
 * resource in prose but carries no `uses` block at all — the same gap
 * Inspire Courage would face if bardic performance didn't already supply a
 * pool for it to ride (`FEATURE_BUFF_POOL_TAG` below). These have no
 * existing pool to ride, so this supplies the missing formula directly,
 * keyed by feature id (stable across name collisions) and consulted as a
 * last-resort fallback alongside `feature.uses?.maxFormula` below. Clean-room
 * from the cited published text; the numeric effect each pool funds stays
 * unwired prose unless a `per-day-activations` entry says otherwise — this
 * table only supplies the missing cap.
 */
export const HAND_RESOLVED_USES_FORMULA: Readonly<Record<string, string>> = {
  // Adrenaline Rush (darechaser, Pathfinder Society Field Guide/PZO9474 p.
  // 10): "a number of rounds per day equal to 4 + her Constitution modifier.
  // At each level after 1st, she can use adrenaline rush for an additional 2
  // rounds."
  sYpUn32u8UCvhGAb: "4 + @abilities.con.mod + 2 * (@class.unlevel - 1)",
  // Blood Pool (bloatmage, Pathfinder Society Field Guide): "a bloatmage's
  // normal pool of blood points is equal to her bloatmage level."
  "15va0QO7X8dk5YTR": "@class.unlevel",
  // Founders' Favor (Westcrown devil, Cheliax: Empire of Devils p. 22): "a
  // pool of favor points equal to his class level + his Intelligence,
  // Wisdom, or Charisma modifier (whichever is highest)."
  YCT3N8TaDSPt1AQb:
    "@class.unlevel + max(@abilities.int.mod, @abilities.wis.mod, @abilities.cha.mod)",
  // Fervor (mystery cultist, Pathfinder Society Field Guide/PZO9255 p. 48):
  // "enter a religious fervor for a number of rounds per day equal to her
  // class level."
  KmtDDLu690DySH1e: "@class.unlevel",
  // Brachiation (Jungle domain, 1st level, hand-authored supplement): "for a
  // number of rounds per day equal to your druid level, you may climb..."
  "druid-domain:jungle:brachiation": "@class.unlevel",
  // Aquatic Veil (Plane of Water domain, 1st level, hand-authored
  // supplement): "you can use this ability a number of times per day equal
  // to 3 + your Wisdom modifier."
  "druid-domain:plane-of-water:aquatic-veil": "3 + @abilities.wis.mod",
  // Aerial Agility (Plane of Air domain, 1st level, hand-authored
  // supplement): "you can use this ability a number of times equal to 3 +
  // your Wisdom modifier."
  "druid-domain:plane-of-air:aerial-agility": "3 + @abilities.wis.mod",
  // Slither (Serpent domain, 1st level, hand-authored supplement): "you can
  // use this ability a number of times per day equal to 3 + your Wisdom
  // modifier."
  "druid-domain:serpent:slither": "3 + @abilities.wis.mod",
  // Monkey Athletics (Monkey domain, 1st level, hand-authored supplement):
  // "you can use this ability a number of times per day equal to 3 + your
  // Wisdom modifier."
  "druid-domain:monkey:monkey-athletics": "3 + @abilities.wis.mod",
  // Death's Companion (Vulture domain, 1st level, hand-authored supplement):
  // "you may use this ability a number of times per day equal to 3 + your
  // Wisdom modifier."
  "druid-domain:vulture:death-s-companion": "3 + @abilities.wis.mod",
  // Absorb Pain (The Uskbond domain, 1st level, hand-authored supplement):
  // "you can use this ability a number of times per day equal to 3 + your
  // Wisdom modifier."
  "druid-domain:the-uskbond:absorb-pain": "3 + @abilities.wis.mod",
  // One with the Stone (Plane of Earth domain, 8th level, hand-authored
  // supplement): "you can use this ability for a number of rounds per day
  // equal to your druid level."
  "druid-domain:plane-of-earth:one-with-the-stone": "@class.unlevel",
  // Spelunker (Plane of Earth domain, 1st level, hand-authored supplement):
  // "you can use this ability a number of times per day equal to 3 + your
  // Wisdom modifier."
  "druid-domain:plane-of-earth:spelunker": "3 + @abilities.wis.mod",
  // Mantle against Chaos (Order inquisition): "you can use this ability for
  // a number of minutes per day equal to your inquisitor level (minimum
  // 1)."
  "inquisition-power:order:mantle-against-chaos": "max(1, @class.unlevel)",
};

/** The final family DC from `abilityDCs` for `key`, or `undefined` when absent/not computed. */
function abilityDCFor(
  abilityDCs: readonly DerivedAbilityDC[] | undefined,
  key: string,
): number | undefined {
  return abilityDCs?.find((d) => d.key === key)?.dc;
}

export interface DerivedResourcePool {
  /** Stable pool id (the class-feature id). */
  id: string;
  /** Display label, e.g. "Rage". */
  name: string;
  /** Maximum uses, from `uses.maxFormula`. */
  max: number;
  /**
   * What a night's rest sets this pool's remaining uses to. Defaults to `max`
   * — byte-identical to the earlier behavior, since RAW for almost every pool here
   * (Rage, Ki, Bardic Performance, Channel Energy, Lay on Hands, …) a rest
   * simply tops the pool back up to its cap.
   *
   * Arcane Reservoir is the one modeled exception: Advanced Class Guide p.
   * 12 reads "the arcanist's arcane reservoir can hold a maximum amount of
   * magical energy equal to 3 + the arcanist's level. Each day, when
   * preparing spells, the arcanist's arcane reservoir fills with raw
   * magical energy, gaining a number of points equal to 3 + 1/2 her
   * arcanist level. Any points she had from the previous day are lost."
   * — the refill is strictly lower than the cap, and a rest *sets* the pool
   * to the refill value rather than topping it up to max (leftover points
   * are explicitly lost, not carried forward). See `arcaneReservoirRestValue`.
   */
  restValue: number;
  /** Recharge period, e.g. "day". */
  per?: string;
  /** Class the feature was granted by (for display). */
  classTag: string;
  /**
   * One-line mechanical summary — derived from the feature's vendored
   * `actions[]` where present (e.g. Acid Dart's "ranged touch · 1d6+2 acid",
   * Channel Energy's "4d6 (DC 15 Will)"), via `actionBasedDetail`. A handful
   * of features have real mechanics that carry no vendored action data at
   * all (Smite Evil's attack/damage/AC scaling) and keep a hand-authored
   * fallback instead — see the `deriveResourcePools` body. Undefined when
   * neither applies (Rage has nothing beyond its `uses.maxFormula`). Also
   * carries an addendum for any OTHER granted feature that shares this pool
   * via `uses.source` (e.g. a paladin's Channel Positive Energy, which
   * spends Lay on Hands uses rather than having its own cap — see the
   * "linked features" pass). The tracker renders this as the sub-line of the
   * resource row.
   */
  detail?: string;
  /**
   * Buff ids (`RefData.buffs` keys) this pool can activate — resolved from
   * the granting `ClassFeature.grantsBuffs` UUIDs (or, for a linked feature
   * with no independent pool of its own — e.g. Inspire Courage, see the
   * "linked features" pass — from ITS `grantsBuffs`, merged onto the pool it
   * draws uses from). Most vendored features carrying `grantsBuffs` point
   * outside the vendored buff slice (a feat, an item, or an unvendored
   * ability) and resolve to nothing here; a handful — Rage, Inspire Courage,
   * Aura of Protection, and hunter's Animal Focus among them — do point at a
   * real vendored buff. Unresolvable UUIDs are silently skipped, never
   * thrown. Empty when none resolve. The tracker uses this to render an
   * activate/deactivate toggle; it deliberately does NOT drain the pool's
   * uses on activation (see `deriveResourcePools`'s doc comment), except on
   * an item pool, whose budget IS the buff (see `itemActivation`).
   */
  linkedBuffIds: string[];
  /**
   * Nonlethal damage each point spent from this pool inflicts on its owner —
   * the kineticist's Burn and nothing else ("For each point of burn she
   * accepts, a kineticist takes 1 point of nonlethal damage per character
   * level"), so it equals TOTAL character level. The tracker applies and
   * reverses it as the pool is drained and restored; see
   * `apps/web/src/model/resources.ts`.
   *
   * Undefined for every other pool, and for a Psychokinetcist — Mind Burn
   * replaces the nonlethal damage outright with a Wisdom-based penalty (see
   * `mindBurnDetailLabel`), so there is nothing to apply.
   */
  nonlethalPerUse?: number;
  /**
   * Hand-authored, non-vendored toggleable effects this pool's power can
   * activate (inquisitor Judgments, skald Inspired Rage) — the `linkedBuffIds`
   * counterpart for classes whose activated abilities carry no vendored
   * `RefData.buffs` entry to resolve. See `toggle-buffs.ts`'s doc comment.
   * Undefined for every other pool.
   */
  tableOptions?: ToggleBuffOption[];
  /**
   * Set on a pool belonging to an equipped magic item (`item-activations.ts`):
   * the item's caster level for its linked buff, and how the pool is spent.
   * A `"round"` meter is spent by the round clock while the buff runs; a
   * `"use"` meter spends one per activation. `rounds` is the item's own stated
   * duration, when it has one. Undefined for every other pool.
   */
  itemActivation?: {
    itemId: string;
    casterLevel: number;
    meter: "round" | "use";
    rounds?: number;
  };
}

/**
 * Scan granted class features for `uses.maxFormula` pools. `abilities` (from a
 * computed sheet) lets formulas like Rage's `@abilities.con.mod` resolve against
 * final scores; omit it to use base scores.
 *
 * `abilityDCs` (optional, `DerivedSheet.abilityDCs`): this module independently
 * evaluates each feature's own vendored `dcFormula` to build its `detail`
 * string, which would silently drift from `ability-dcs.ts`'s FINAL DC once an
 * `abilityDC.<family>`-targeted modifier applies (e.g. a +2 channel feat) —
 * the resources panel would keep showing the pre-modifier number. When given,
 * the features with an unambiguous 1:1 family mapping (Channel Energy and
 * its cleric/paladin/warpriest/antipaladin reflavors -> `"channel"`; the
 * alchemist's Bomb -> `"bomb"`; Stunning Fist and Quivering Palm by exact
 * name, see `POOL_FAMILY_BY_FEATURE_NAME`) substitute the family's final
 * `dc` for the independently-evaluated one instead. Deliberately
 * conservative: no other feature is matched (hex/cruelty/mesmerist trick
 * have no DC-bearing resource pool in this file to override), and omitting
 * the param keeps every call site's existing output byte-identical.
 */
export function deriveResourcePools(
  doc: CharacterDoc,
  refData: RefData,
  abilities?: Record<string, AbilityView>,
  abilityDCs?: readonly DerivedAbilityDC[],
): DerivedResourcePool[] {
  const rollData = buildRollData(doc, refData, abilities as Parameters<typeof buildRollData>[2]);
  const pools: DerivedResourcePool[] = [];
  const poolMaxBonusByFeatureTag = collectFeatPoolBonuses(doc, refData, abilities);
  const poolIdByTag = new Map<string, string>();
  // Features with no independent daily cap of their own (`uses.source` instead
  // of `uses.maxFormula`, e.g. Channel Positive Energy drawing on Lay on
  // Hands — or, for Inspire Courage, no `uses` block at all, resolved via
  // FEATURE_BUFF_POOL_TAG below) but with vendored `actions` and/or
  // `grantsBuffs` worth surfacing — merged into the referenced pool's
  // `detail`/`linkedBuffIds` in a second pass below, once every pool's tag is
  // known.
  const linkedFeatures: { feature: ClassFeature; featureRollData: RollData; linkedTag: string }[] =
    [];

  const clericWisdomHouserule = doc.build.settings?.clericWisdomHouserule ?? false;

  const grants = collectGrantedFeatures(doc, refData);
  // A vendored `uses.maxFormula` referencing `@resources.<tag>` (Foundry's
  // per-day-use-counter namespace) is a live LINK to another pool, not an
  // independent daily allotment — deriving a counted pool from it would
  // invent a per-day limit the published rules don't state. The only vendored
  // occurrence is Gunslinger Utility Shot (`@resources.grit.value`), whose
  // RAW (Ultimate Combat, deeds: "if the gunslinger has at least 1 grit
  // point, she can perform all of the following utility shots") gates on
  // HAVING grit at all, with no use count — so such grants are skipped
  // outright rather than surfacing a counter that isn't in the book. (The
  // web app's `RollData.resources` — what vendored NOTE text like
  // "[[@resources.grit.value]]" resolves against — is unrelated to this
  // skip: see `resourcePoolRollDataResources` below.)
  const referencesResources = (g: GrantedFeature): boolean => {
    const formula = g.resourcePool
      ? g.resourcePool.usesFormula
      : refData.classFeatures[g.grant.featureId]?.uses?.maxFormula;
    return typeof formula === "string" && formula.includes("@resources");
  };

  const processGrant = ({ classTag, grant, resourcePool }: GrantedFeature): void => {
    const classLevel = classFeatureLevel(doc, classTag);
    // `@class.unlevel` inside a feature formula refers to THIS (granting) class's
    // level — for a domain/school grant that's the cleric/wizard level.
    let featureRollData = { ...rollData, class: { level: classLevel, unlevel: classLevel } };
    // Cleric Wisdom house-rule (default off): cleric-tagged grants (base-class
    // features AND domain powers, both carry classTag "cleric" — see
    // `collectGrantedFeatures`) evaluate their formulas with `@abilities.cha`
    // aliased to Wisdom's values. Scoped to a per-grant COPY of
    // `featureRollData` — the character's real ability scores/mods (used
    // everywhere else: skills, saves, other classes' formulas) are untouched,
    // and non-cleric classTags (paladin's Lay on Hands/Channel Positive
    // Energy, bard's Bardic Performance, sorcerer/oracle Cha-based
    // casting,...) never see this.
    if (clericWisdomHouserule && classTag === "cleric") {
      featureRollData = withClericWisdomHouserule(featureRollData);
    }

    // Bloodline powers carry a pre-computed formula (no vendored
    // `RefData.classFeatures` entry exists for them — see `bloodlines.ts`).
    // Evaluated against the plain `rollData` (its formulas reference
    // `@classes.sorcerer.level` directly, not the granting-class-contextual
    // `@class.unlevel` the vendored-feature path below relies on).
    if (resourcePool) {
      let poolMax: number | null;
      try {
        poolMax = tryEvaluateFormula(resourcePool.usesFormula, rollData);
      } catch {
        return;
      }
      if (poolMax === null || Number.isNaN(poolMax) || poolMax <= 0) return;
      if (pools.some((p) => p.id === grant.featureId)) return;
      const truncatedMax = Math.trunc(poolMax);
      pools.push({
        id: grant.featureId,
        name: grant.name,
        max: truncatedMax,
        restValue: truncatedMax,
        per: resourcePool.per,
        classTag,
        detail: resourcePool.detail,
        // Bloodline powers are hand-authored (bloodlines.ts), not vendored
        // `ClassFeature`s, so there's no `grantsBuffs` to resolve here.
        linkedBuffIds: [],
      });
      return;
    }

    const feature = refData.classFeatures[grant.featureId];
    if (!feature) return;
    // Channel-progression archetype overrides (channel-variants.ts): a
    // variant's usesFormula both replaces a vendored maxFormula (Blossoming
    // Light) and SUPPLIES one for a `uses.source`-shaped base (Hospitaler's
    // own pool where the base paladin spends Lay on Hands), which keeps the
    // feature out of the linked-merge branch below.
    const isChannel = CHANNEL_ENERGY_NAME_RE.test(feature.name);
    const channelVariant = isChannel ? channelVariantFor(doc, classTag) : undefined;
    // A formula-less prestige Channel Energy grant (Death Slayer) becomes a
    // real standalone pool only when no other class supplies a base channel
    // feature — with one, the prestige levels ride the stacking rules
    // instead, and a second counter for one budget would be wrong. See
    // channel-variants.ts's prestige section.
    const channelPrestige =
      isChannel && !channelVariant && !feature.uses && (feature.actions?.length ?? 0) === 0
        ? CHANNEL_PRESTIGE_GRANTS[classTag]
        : undefined;
    const prestigeActive =
      channelPrestige !== undefined && !hasBaseChannelClass(doc, refData, classTag);
    const formula =
      channelVariant?.usesFormula ??
      (prestigeActive ? channelPrestige.usesFormula : undefined) ??
      feature.uses?.maxFormula ??
      HAND_RESOLVED_USES_FORMULA[feature.id];
    if (!formula) {
      // No maxFormula — either nothing (most features) or a `uses.source`
      // pointer to another feature's pool. Either way it can't become its
      // own pool row (see `ClassFeature.uses` doc comment); stash it for the
      // linked-feature merge pass if it has actions and/or grantsBuffs worth
      // surfacing on the pool it draws from.
      const linkedTag = feature.uses?.source ?? FEATURE_BUFF_POOL_TAG[feature.name];
      if (linkedTag && (feature.actions?.length || feature.grantsBuffs.length > 0)) {
        linkedFeatures.push({ feature, featureRollData: featureRollData as RollData, linkedTag });
      }
      return;
    }
    // Psychic Phrenic Pool ability correction (Occult Adventures): the
    // vendored feature's `uses.maxFormula` (`floor(@class.unlevel / 2) +
    // @abilities.cha.mod`) hardcodes Charisma, but RAW the pool's ability is
    // discipline-determined — Wisdom for 6 of the 12 core disciplines (see
    // `PSYCHIC_DISCIPLINES`' doc comment). Reuses the cleric house-rule's
    // scoped cha→wis alias, gated on THIS feature only (a per-feature copy;
    // nothing else the psychic evaluates sees the alias). No discipline
    // chosen, an unknown tag, or a Charisma-based discipline keeps the
    // vendored formula untouched.
    if (
      feature.tag === "phrenicPool" &&
      classTag === "psychic" &&
      doc.build.psychicDiscipline &&
      PSYCHIC_DISCIPLINES[doc.build.psychicDiscipline]?.phrenicPoolAbility === "wis"
    ) {
      featureRollData = withClericWisdomHouserule(featureRollData);
    }
    // Psychokinetcist (Occult Adventures p.56) Mind Burn: "He can accept an
    // amount of burn equal to his Wisdom modifier (rather than 3 + his
    // Wisdom modifier)." Both the ability AND the shape of the cap change,
    // so this replaces the vendored `3 + @abilities.con.mod` outright rather
    // than aliasing one ability onto another the way the phrenic-pool
    // correction above does.
    const effectiveFormula =
      feature.tag === "burn" && classTag === "kineticist" && isPsychokinetcist(doc)
        ? "@abilities.wis.mod"
        : formula;
    let max: number | null;
    try {
      max = tryEvaluateFormula(effectiveFormula, featureRollData);
    } catch {
      return;
    }
    if (max === null || Number.isNaN(max) || max <= 0) return;
    if (pools.some((p) => p.id === feature.id)) return;

    // Smite Evil's attack/damage/AC scaling has no vendored action data at
    // all (only a bare "Use" activation) — kept hand-authored. Everything
    // else prefers the generic vendored-action-derived detail (Channel
    // Energy's dice/DC, Lay on Hands' healing dice, Acid Dart's ranged-touch
    // acid damage, ...), which is what gives a paladin's own Channel
    // Positive Energy a dice line too.
    // Antipaladin's Smite Good (tag `smiteGood`) is the same "bare Use, no
    // vendored action data" shape as Smite Evil — mirrored here rather than
    // falling through to `actionBasedDetail` (which would return undefined).
    let detail: string | undefined;
    let nonlethalPerUse: number | undefined;
    if (feature.tag === "smiteEvil" && classTag === "paladin") {
      const featureAbilities = (featureRollData as RollData).abilities as
        | { cha?: { mod?: number } }
        | undefined;
      const chaMod = featureAbilities?.cha?.mod ?? 0;
      detail = smiteEvilLabel(smiteEvilDetail(classLevel, chaMod));
    } else if (feature.tag === "smiteGood" && classTag === "antipaladin") {
      const featureAbilities = (featureRollData as RollData).abilities as
        | { cha?: { mod?: number } }
        | undefined;
      const chaMod = featureAbilities?.cha?.mod ?? 0;
      detail = smiteGoodLabel(smiteEvilDetail(classLevel, chaMod));
    } else if (feature.tag === "burn" && classTag === "kineticist") {
      // Burn's nonlethal-per-point rule has no vendored action data (only the
      // `3 + Con` `uses.maxFormula` that made this pool) — hand-authored,
      // same posture as Smite Evil above.
      if (isPsychokinetcist(doc)) {
        // Mind Burn swaps the nonlethal damage for a stacking Wis-based
        // penalty, so the whole sub-line is different (not just scaled), and
        // `nonlethalPerUse` stays unset.
        detail = mindBurnDetailLabel(classLevel, doc.live.resources[feature.id]?.used ?? 0);
      } else {
        const characterLevel = doc.identity.classes.reduce((sum, c) => sum + c.level, 0);
        detail = burnDetailLabel(characterLevel, classLevel);
        nonlethalPerUse = Math.max(1, characterLevel);
      }
    } else if (feature.tag === "bomb" && classTag === "alchemist") {
      // Bomb's vendored action damage formula is a flat, non-scaling "1d6"
      // (confirmed against the pinned data slice — it neither scales with
      // alchemist level nor adds the Intelligence-modifier addend RAW
      // grants) — hand-authored damage override, same posture as Smite
      // Evil/Burn above. The save DC (from the vendored action's
      // `dcFormula`, `10 + 1/2 level + Int mod`) is already correct, so it's
      // reused via the same `formatSaveLabel` helper `actionBasedDetail`
      // relies on rather than re-deriving it.
      const featureAbilities = (featureRollData as RollData).abilities as
        | { int?: { mod?: number } }
        | undefined;
      const intMod = featureAbilities?.int?.mod ?? 0;
      const damage = bombDamageDetail(classLevel, intMod);
      const action = feature.actions?.[0];
      const saveLabel = action?.save
        ? formatSaveLabel(
            action.save,
            featureRollData as RollData,
            abilityDCFor(abilityDCs, "bomb"),
          )
        : null;
      detail = saveLabel ? `${damage.damageLabel} (${saveLabel})` : damage.damageLabel;
    } else if (feature.tag === "judgment" && classTag === "inquisitor") {
      // the eight judgment types have no vendored buff to resolve (see
      // judgments.ts) — surfaced via `tableOptions` below instead of
      // `linkedBuffIds`; this just annotates the simultaneous-count cap.
      detail = judgmentPoolDetail(classLevel);
    } else if (feature.tag === "bardicPerformance" && classTag === "bard") {
      // Inspire Courage rides its vendored linked buff (FEATURE_BUFF_POOL_TAG
      // below); every other CRB performance type has no vendored buff —
      // surfaced via `tableOptions`, see bardic-performances.ts.
      detail = BARDIC_PERFORMANCE_DETAIL;
    } else if (feature.tag === "ragingSong" && classTag === "skald") {
      // same shape as Judgment above — Inspired Rage has no vendored buff
      // (unlike bard's Inspire Courage), see raging-song.ts.
      detail = RAGING_SONG_DETAIL;
    } else if (
      feature.tag === "kiPool" &&
      (classTag === "monk" || classTag === "monkUnchained" || classTag === "ninja")
    ) {
      // Ki-spending powers/tricks have no vendored buff to resolve — surfaced
      // via `tableOptions` below, see ki-spends.ts.
      detail = KI_POOL_DETAIL;
    } else if (feature.tag === "arcanePool" && classTag === "magus") {
      // Pool-spending magus arcana have no vendored buff — surfaced via
      // `tableOptions` below, see arcane-spends.ts.
      detail = ARCANE_POOL_DETAIL;
    } else if (feature.tag === "arcaneReservoir" && classTag === "arcanist") {
      // Pool-spending arcanist exploits have no vendored buff — surfaced via
      // `tableOptions` below, see arcane-spends.ts.
      detail = ARCANE_RESERVOIR_DETAIL;
    } else if (feature.tag === "grit" && classTag === "gunslinger") {
      // Grit-spending deeds have no vendored buff — surfaced via
      // `tableOptions` below, see grit-panache-spends.ts.
      detail = GRIT_DETAIL;
    } else if (feature.tag === "panache" && classTag === "swashbuckler") {
      // Panache-spending deeds have no vendored buff — surfaced via
      // `tableOptions` below, see grit-panache-spends.ts.
      detail = PANACHE_DETAIL;
    } else if (feature.tag === "sacredWeapon" && classTag === "warpriest") {
      // Sacred Weapon's blessing-derived riders have no vendored buff —
      // surfaced via `tableOptions` below, see sacred-weapon-spends.ts.
      detail = SACRED_WEAPON_DETAIL;
    } else if (feature.tag === "mentalFocus" && classTag === "occultist") {
      // Occultist focus powers have no vendored buff — surfaced via
      // `tableOptions` below, see mental-focus-spends.ts.
      detail = MENTAL_FOCUS_DETAIL;
    } else {
      const family = isChannel ? "channel" : POOL_FAMILY_BY_FEATURE_NAME[feature.name];
      const familyDC = family ? abilityDCFor(abilityDCs, family) : undefined;
      // Holy Vindicator levels stack into the channel formulas outright (a
      // general stack, dice and DC alike); the DC side is mirrored in
      // ability-dcs.ts, which supplies `familyDC` on the production path.
      const stackingBonus = isChannel ? channelStackingLevels(doc, classTag) : 0;
      const detailRollData =
        stackingBonus > 0
          ? {
              ...featureRollData,
              class: { level: classLevel, unlevel: classLevel + stackingBonus },
            }
          : featureRollData;
      const detailFeature = prestigeActive
        ? {
            ...feature,
            actions: [
              {
                damage: { formula: channelPrestige.damageFormula, types: ["positive"] },
                save: { type: "will", dcFormula: channelPrestige.dcFormula },
              },
            ],
          }
        : withChannelVariantFormulas(feature, channelVariant);
      detail = actionBasedDetail(detailFeature, detailRollData as RollData, familyDC);
      const notes = [
        channelVariant?.note,
        prestigeActive ? channelPrestige.note : undefined,
        // Death Slayer's stack is dice-only AND undead-only — a reminder
        // rather than a formula substitution, which would overstate the
        // heal dice (see channel-variants.ts's prestige section).
        isChannel && classTag !== "deathSlayer" && deathSlayerLevels(doc) > 0
          ? "Death Slayer levels stack when determining damage dice against undead"
          : undefined,
      ].filter((n): n is string => n !== undefined);
      for (const n of notes) detail = detail ? `${detail} · ${n}` : n;
    }

    // The character's chosen archetypes for THIS granting class — bard/skald
    // performance toggle lists are archetype-aware (variants drop replaced
    // base performance types and add their own; see
    // bardic-performance-variants/ and raging-song-variants.ts).
    const classArchetypeIds = (doc.build.archetypes ?? []).filter(
      (id) => refData.archetypes[id]?.classTag === classTag,
    );

    let tableOptions: ToggleBuffOption[] | undefined;
    if (feature.tag === "judgment" && classTag === "inquisitor") {
      tableOptions = judgmentToggleOptions();
    } else if (feature.tag === "bardicPerformance" && classTag === "bard") {
      tableOptions = bardicPerformanceToggleOptions(classLevel, classArchetypeIds);
    } else if (feature.tag === "ragingSong" && classTag === "skald") {
      tableOptions = ragingSongToggleOptions(classLevel, classArchetypeIds);
    } else if (
      feature.tag === "kiPool" &&
      (classTag === "monk" || classTag === "monkUnchained" || classTag === "ninja")
    ) {
      // Ki Pool spend toggles come from ki-spends.ts — an empty result stays
      // `undefined` rather than `[]` so the tracker never renders an empty
      // toggle section.
      tableOptions = emptyToUndefined(
        kiSpendToggleOptions(
          classTag,
          classLevel,
          classArchetypeIds,
          doc.build.monkKiPowers ?? [],
          doc.build.ninjaTricks ?? [],
        ),
      );
    } else if (feature.tag === "arcanePool" && classTag === "magus") {
      tableOptions = emptyToUndefined(
        arcanePoolToggleOptions(classLevel, classArchetypeIds, doc.build.magusArcana ?? []),
      );
    } else if (feature.tag === "arcaneReservoir" && classTag === "arcanist") {
      tableOptions = emptyToUndefined(
        arcaneReservoirToggleOptions(doc.build.arcanistExploits ?? []),
      );
    } else if (feature.tag === "grit" && classTag === "gunslinger") {
      tableOptions = emptyToUndefined(
        gritToggleOptions(classLevel, new Set(characterFeatSlugs(doc, refData))),
      );
    } else if (feature.tag === "panache" && classTag === "swashbuckler") {
      tableOptions = emptyToUndefined(panacheToggleOptions(classLevel, classArchetypeIds));
    } else if (feature.tag === "sacredWeapon" && classTag === "warpriest") {
      tableOptions = emptyToUndefined(sacredWeaponToggleOptions(classLevel, classArchetypeIds));
    } else if (feature.tag === "mentalFocus" && classTag === "occultist") {
      tableOptions = emptyToUndefined(
        mentalFocusToggleOptions(
          classLevel,
          [...new Set(doc.build.occultistImplements ?? [])],
          doc.build.occultistFocusPowers ?? [],
        ),
      );
    }

    // Generic per-day activation toggles (per-day-activations/): hand-authored
    // self-facing effects keyed by this vendored feature's pack id — the
    // pool-spend pattern above generalized so ANY pool row can carry
    // activation toggles without a named per-tag branch. Appended after the
    // named branches so a feature that someday grows both keeps its
    // class-specific menu first.
    const perDayOptions = perDayActivationToggleOptions(feature.id, classTag, classLevel);
    if (perDayOptions.length > 0) {
      tableOptions = [...(tableOptions ?? []), ...perDayOptions];
    }

    // Feats that raise this pool's maximum (Extra Rage, Extra Reservoir, …
    // see feat-effects.ts FEAT_POOL_EFFECTS) — additive, keyed by the
    // class-feature's tag so unrelated same-named pools aren't affected.
    const featBonus = feature.tag ? (poolMaxBonusByFeatureTag.get(feature.tag) ?? 0) : 0;
    const poolMax = Math.trunc(max) + featBonus;

    const restValue =
      feature.tag === "arcaneReservoir" && classTag === "arcanist"
        ? arcaneReservoirRestValue(classLevel, featBonus, poolMax)
        : poolMax;

    if (feature.tag) poolIdByTag.set(feature.tag, feature.id);

    // Bloodrager's "Bloodrage": the vendored feature's `grantsBuffs` is empty
    // (unlike barbarian's Rage, which points at the vendored "Rage" buff) —
    // see `bloodrage.ts`'s doc comment for why reusing that buff directly
    // would also be numerically wrong (its formulas hardcode
    // `@classes.barbarian.level`). `BLOODRAGE_BUFF_ID` isn't a `refData.buffs`
    // key; `ResourcesPanel.tsx`'s linked-buff toggle resolves it against the
    // hand-authored `BLOODRAGE_BUFF` constant instead (`toggleLinkedBuff`
    // accepts any `Buff`-shaped object, not specifically one sourced from
    // `refData.buffs`).
    let linkedBuffIds =
      feature.tag === "bloodrage" && classTag === "bloodrager"
        ? [BLOODRAGE_BUFF_ID]
        : resolveGrantsBuffs(feature.grantsBuffs, refData);

    // Inspire Courage rides the Bardic Performance POOL feature's vendored
    // linked buff, and the pool feature itself is never the thing an
    // archetype replaces — so when a chosen bard archetype replaces Inspire
    // Courage, the suppression has to happen here rather than through the
    // archetype swap machinery (see bardVariantRemovesInspireCourage).
    if (
      feature.tag === "bardicPerformance" &&
      classTag === "bard" &&
      bardVariantRemovesInspireCourage(classArchetypeIds)
    ) {
      linkedBuffIds = linkedBuffIds.filter(
        (id) => !/inspire courage/i.test(refData.buffs[id]?.name ?? ""),
      );
    }

    // Alchemist Cognatogen (Ultimate Magic discovery): RAW it's brewed in
    // place of a mutagen, so it shares the Mutagen pool rather than getting
    // one of its own — the three Cognatogen buffs just join the three
    // vendored Mutagen buffs already linked here. Keyed on the feature NAME
    // because the vendored Mutagen `ClassFeature` carries no `tag` (unlike
    // Bloodrage above); see `cognatogen.ts` for why the buffs are hand-
    // authored rather than vendored.
    if (
      classTag === "alchemist" &&
      feature.name === "Mutagen" &&
      (doc.build.alchemistDiscoveries ?? []).includes(COGNATOGEN_DISCOVERY_ID)
    ) {
      linkedBuffIds.push(...Object.values(COGNATOGEN_BUFF_IDS));
    }

    // Mnemostiller archetype's Rasugen: RAW "replaces mutagen" outright (and
    // bars mutagen/cognatogen/inspiring cognatogen from ever being gained by
    // other means), unlike Cognatogen above which shares the pool alongside
    // the vendored buffs. The vendored "Rasugen" archetype feature carries no
    // `pairedBaseFeatureUuid`, so the base Mutagen class feature still
    // derives its pool here rather than being suppressed — this repurposes
    // that same pool for a mnemostiller instead of growing a second one, by
    // dropping the vendored Mutagen buffs (and any Cognatogen ids, though RAW
    // a mnemostiller can never have picked that discovery) and linking
    // `rasugen.ts`'s hand-authored buff in their place.
    if (
      classTag === "alchemist" &&
      feature.name === "Mutagen" &&
      classArchetypeIds.includes("alchemist:mnemostiller")
    ) {
      const cognatogenIds = new Set<string>(Object.values(COGNATOGEN_BUFF_IDS));
      linkedBuffIds = linkedBuffIds.filter(
        (id) => !cognatogenIds.has(id) && !(refData.buffs[id]?.name ?? "").startsWith("Mutagen,"),
      );
      linkedBuffIds.push(RASUGEN_BUFF_ID);
    }

    pools.push({
      id: feature.id,
      name: channelVariant?.displayName ?? feature.name,
      max: poolMax,
      restValue,
      // A variant-, prestige-, or hand-resolved-supplied pool (no vendored
      // `uses` block of its own) is a daily budget per the published text.
      per:
        feature.uses?.per ??
        (channelVariant?.usesFormula || prestigeActive || HAND_RESOLVED_USES_FORMULA[feature.id]
          ? "day"
          : undefined),
      classTag,
      detail,
      nonlethalPerUse,
      linkedBuffIds,
      tableOptions,
    });
  };

  for (const g of grants) {
    if (referencesResources(g)) continue;
    processGrant(g);
  }

  for (const { feature, featureRollData, linkedTag } of linkedFeatures) {
    const poolId = poolIdByTag.get(linkedTag);
    if (!poolId) continue;
    const pool = pools.find((p) => p.id === poolId);
    if (!pool) continue;

    const channelDC = CHANNEL_ENERGY_NAME_RE.test(feature.name)
      ? abilityDCFor(abilityDCs, "channel")
      : undefined;
    const linkedDetail = actionBasedDetail(feature, featureRollData, channelDC);
    if (linkedDetail) {
      pool.detail = pool.detail
        ? `${pool.detail} · ${feature.name}: ${linkedDetail}`
        : `${feature.name}: ${linkedDetail}`;
    }

    for (const buffId of resolveGrantsBuffs(feature.grantsBuffs, refData)) {
      if (!pool.linkedBuffIds.includes(buffId)) pool.linkedBuffIds.push(buffId);
    }
  }

  // Feats whose vendored `uses.maxFormula` makes them their own resource pool
  // (Combat Reflexes' AoOs/round, Alignment Channel's uses/day, ...) — see
  // `deriveFeatResourcePools`'s doc comment for why this is a separate scan
  // from the class-feature loop above (character-level roll data, not a
  // granting class's contextual `@class.unlevel`).
  pools.push(...deriveFeatResourcePools(doc, refData, rollData));

  // Alternate racial traits carrying a hand-authored pool (Sylph's Storm in
  // the Blood) — same character-level roll data as the feat scan above.
  pools.push(...deriveRacialTraitResourcePools(doc, refData, rollData));

  // The vendored catalog's counterpart, off `RacialTrait.uses`.
  pools.push(...deriveVendoredRacialTraitResourcePools(doc, refData, rollData));

  // Character traits carrying a vendored `uses.maxFormula` (campaign/faction
  // traits like "A Sure Thing") — same character-level roll data as the
  // scans above.
  pools.push(...deriveTraitResourcePools(doc, refData, rollData));

  // Metered spell-like-ability grants with no source pool of their own
  // (`sla:*` ids — see `spell-like-abilities/index.ts`); grants that attach
  // to a pool already derived above add nothing here.
  pools.push(...deriveSlaResourcePools(doc, refData, abilities));

  // Magus arcana / oracle revelation / shaman hex selections that mimic a
  // named metamagic feat once a day (`free-metamagic-grants.ts`). None of
  // them is a vendored class feature, so there is no `uses` block to read —
  // the allotment comes from the table.
  pools.push(...deriveFreeMetamagicGrantPools(doc));

  // Equipped magic items that activate a spell buff (Boots of Speed's haste).
  pools.push(...deriveItemActivationPools(doc, refData));

  return pools;
}

/**
 * A one-use daily pool per selected free-metamagic grant, so the spell panel's
 * free application has something to spend and a night's rest refills it. Flat
 * counts (every entry is once per day), so nothing here evaluates a formula.
 */
function deriveFreeMetamagicGrantPools(doc: CharacterDoc): DerivedResourcePool[] {
  return characterFreeMetamagicGrants(doc).map((def) => ({
    id: freeMetamagicGrantPoolId(def),
    name: def.label,
    max: def.usesPerDay,
    restValue: def.usesPerDay,
    per: "day",
    classTag: def.classTag,
    detail: def.note,
    linkedBuffIds: [],
  }));
}

/**
 * One pool per equipped item listed in `ITEM_ACTIVATIONS`, keyed by item id so
 * a second copy in the pack shares it, and so its spent count survives the
 * gear list being reordered. An entry whose buff isn't vendored is skipped.
 */
function deriveItemActivationPools(doc: CharacterDoc, refData: RefData): DerivedResourcePool[] {
  const pools: DerivedResourcePool[] = [];
  for (const inst of doc.build.gear) {
    if (!inst.equipped || !inst.itemId) continue;
    const item = refData.items[inst.itemId];
    const def = item ? ITEM_ACTIVATIONS[item.name] : undefined;
    if (!item || !def) continue;
    const id = itemActivationPoolId(item.id);
    if (pools.some((p) => p.id === id)) continue;
    const subType = def.buffSubType ?? "spell";
    const buff = Object.values(refData.buffs).find(
      (b) => b.name === def.buff && b.subType === subType,
    );
    if (!buff) continue;
    const casterLevel = item.cl ?? 1;
    pools.push({
      id,
      name: item.name,
      max: def.perDay,
      restValue: def.perDay,
      per: "day",
      classTag: "item",
      // An item power is the item itself, so naming it again says nothing.
      ...(subType === "spell" && {
        detail:
          def.meter === "round"
            ? `${buff.name} at CL ${casterLevel}, spent a round at a time while active`
            : `${buff.name} at CL ${casterLevel}`,
      }),
      linkedBuffIds: [buff.id],
      itemActivation: {
        itemId: item.id,
        casterLevel,
        meter: def.meter,
        ...(def.rounds !== undefined ? { rounds: def.rounds } : {}),
      },
    });
  }
  return pools;
}

/**
 * Cleric Wisdom house-rule: returns a COPY of `data` with `abilities.cha`
 * aliased to `abilities.wis`'s values, for evaluating a single cleric-tagged
 * grant's formulas (Channel Energy's `uses.maxFormula` and its actions'
 * `dcFormula`, both written against `@abilities.cha.mod` in the vendored data
 * — see `class-features.json`'s `channelEnergy` entry). Does NOT touch
 * `data.abilities.wis` itself or any other roll-data field, so anything ELSE
 * evaluated against the (non-copied) base `rollData` — the character's actual
 * ability scores, skills, saves, other classes' formulas — is unaffected.
 * `data.abilities` is untyped (`RollData` is `Record<string, unknown>`), so
 * this reads defensively and no-ops if the shape it expects (`buildRollData`'s
 * `{ base, total, mod, baseMod }` per ability) isn't there.
 */
function withClericWisdomHouserule<T extends RollData>(data: T): T {
  const abilities = data.abilities;
  if (!abilities || typeof abilities !== "object") return data;
  const wis = (abilities as Record<string, unknown>).wis;
  if (!wis || typeof wis !== "object") return data;
  return { ...data, abilities: { ...abilities, cha: { ...wis } } };
}

/**
 * Foundry compendium UUID -> foundry `_id`, e.g.
 * "Compendium.pf1.buffs.Item.abc123" -> "abc123". Local to this module (no
 * runtime dependency on `@pf1/data-pipeline`, which only ships the pipeline
 * itself) — mirrors `data-pipeline/src/util/uuid.ts`'s `parseUuid`.
 */
const COMPENDIUM_UUID_RE = /^Compendium\.pf1\.[^.]+\.Item\.([^.]+)$/;

/**
 * Resolve a `ClassFeature.grantsBuffs` UUID list against `refData.buffs`,
 * dropping anything outside the vendored slice — never throwing. Most
 * vendored features carrying `grantsBuffs` point outside the vendored buff
 * slice; a handful — Rage, Inspire Courage, Aura of Protection, and hunter's
 * Animal Focus among them — resolve to a real vendored buff.
 *
 * Nine features whose `grantsBuffs` UUIDs do NOT resolve to a buff (7 unique
 * UUIDs, `Spellbooks (ARC/MAG/WIZ)` sharing one): the data
 * pipeline's `grantsBuffs` field
 * (`transform/classes.ts`) is populated from Foundry's generic
 * `links.supplements` — NOT a buffs-only relation — so it also picks up linked
 * feats and items. Checked each of the 7 against the raw pinned clone:
 * Endurance, Eschew Materials, Leadership, Scribe Scroll, Stunning Fist, and
 * Improved Unarmed Strike all resolve to entries in the `feats` pack
 * (`Compendium.pf1.feats.Item.*`); Spellbooks resolves to an item
 * (`Compendium.pf1.items.Item.*`, a spellbook, not a buff). None of the 9 are
 * buffs at all, so there is nothing to vendor — dropping the link (this
 * function's existing behavior) is the correct, already-implemented
 * disposition for every one of them. The feats among them are separately,
 * correctly granted via `ClassFeatureGrant` / `apps/web/src/model/ feats.ts`'s
 * `grantedFeats`, which is why this silent drop never loses any player-facing
 * information.
 */
function resolveGrantsBuffs(uuids: readonly string[], refData: RefData): string[] {
  const ids: string[] = [];
  for (const uuid of uuids) {
    const id = COMPENDIUM_UUID_RE.exec(uuid)?.[1];
    if (id && refData.buffs[id] && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/**
 * Hand-authored routing for sub-powers that grant a buff but carry no
 * `uses` block of their own at all (unlike Channel Positive Energy's
 * `uses.source: "layOnHands"`, Inspire Courage — and the rest of the bardic
 * "performance types" — have no vendored pointer back to the pool of rounds
 * they spend). Clean-room from the published rules (every bardic performance
 * type draws from the SAME pool of rounds/day; a type itself has no
 * independent cap) — keyed by feature name, used only to resolve
 * `grantsBuffs` onto the right pool for the "linked features" merge pass
 * above. Add future performance-type buffs (Inspire Greatness, …) here if
 * they turn out to resolve against the vendored buff slice too.
 */
const FEATURE_BUFF_POOL_TAG: Readonly<Record<string, string>> = {
  "Inspire Courage": "bardicPerformance",
};

/* ------------------------------------------------- action-derived detail -- */

const SAVE_TYPE_LABELS: Record<string, string> = { fort: "Fort", ref: "Ref", will: "Will" };

function saveTypeLabel(type: string): string {
  if (!type) return "";
  return SAVE_TYPE_LABELS[type] ?? type[0]!.toUpperCase() + type.slice(1);
}

/** Foundry action-type codes that describe an attack roll, mapped to their display prefix. */
const ATTACK_RANGE_PREFIX: Record<string, string> = {
  rsak: "ranged",
  rwak: "ranged",
  msak: "melee",
  mwak: "melee",
};

/**
 * Format a {@link FeatureAction}'s damage into a display fragment — "ranged
 * touch · 1d6+2 acid" (rsak + touch + typed damage), "melee touch · 1d6"
 * (untyped damage types are dropped — "untyped" reads as noise, not
 * information), "heal 3d6" (actionType "heal" — no melee/ranged framing),
 * or a bare dice/number for anything else (e.g. Channel Energy's
 * save-triggered burst, which has no attack roll at all). `null` when the
 * formula can't be evaluated even numerically (fully symbolic formula the
 * evaluator can't isolate dice from, or one it can't parse at all — a feature
 * whose damage won't resolve loses its damage line, never the whole panel).
 */
function formatDamageLabel(action: FeatureAction, data: RollData): string | null {
  const damage = action.damage;
  if (!damage) return null;

  let dice: string | null;
  try {
    dice = formatDiceFormula(damage.formula, data);
  } catch {
    dice = null;
  }
  if (dice === null) {
    let plain: number | null;
    try {
      plain = tryEvaluateFormula(damage.formula, data);
    } catch {
      plain = null;
    }
    if (plain === null || Number.isNaN(plain)) return null;
    dice = String(Math.trunc(plain));
  }

  if (action.actionType === "heal") return `heal ${dice}`;

  const prefix = action.actionType ? ATTACK_RANGE_PREFIX[action.actionType] : undefined;
  if (!prefix) return dice;

  const touchSuffix = action.touch ? " touch" : "";
  const types = damage.types.filter((t) => t !== "untyped");
  const typeSuffix = types.length > 0 ? ` ${types.join("/")}` : "";
  return `${prefix}${touchSuffix} · ${dice}${typeSuffix}`;
}

/**
 * Format a {@link FeatureAction}'s save into "DC 16 Fort", or `null` if its DC
 * formula won't evaluate. `dcOverride`, when given, replaces the
 * independently-evaluated DC outright (see `deriveResourcePools`'s doc
 * comment on `abilityDCs`) — still gated on `save.dcFormula` being present,
 * so a feature with no save DC at all is unaffected either way.
 */
function formatSaveLabel(
  save: NonNullable<FeatureAction["save"]>,
  data: RollData,
  dcOverride?: number,
): string | null {
  if (!save.dcFormula) return null;
  let dc: number | null;
  if (dcOverride !== undefined) {
    dc = dcOverride;
  } else {
    try {
      dc = tryEvaluateFormula(save.dcFormula, data);
    } catch {
      return null;
    }
  }
  if (dc === null || Number.isNaN(dc)) return null;
  const label = saveTypeLabel(save.type);
  return `DC ${Math.round(dc)}${label ? ` ${label}` : ""}`;
}

/**
 * Pick the one action to summarize when a feature carries several (e.g.
 * Channel Energy's heal-living/harm-undead/heal-undead/harm-living quartet —
 * all four share the same dice and DC formulas, so which one wins doesn't
 * change the output). Prefers an action with both damage and a save (most
 * informative), then any action with damage, then any with a save, else the
 * first action (which will have neither and produce no detail).
 */
function pickPrimaryAction(actions: FeatureAction[]): FeatureAction | undefined {
  return (
    actions.find((a) => a.damage && a.save) ??
    actions.find((a) => a.damage) ??
    actions.find((a) => a.save) ??
    actions[0]
  );
}

/**
 * Derive a resource-pool `detail` summary from a class feature's vendored
 * `actions[]` — clean-room formatting over the Foundry actionType/damage/save
 * shape (data, not code). `undefined` when the feature has no actions, or its
 * primary action has neither damage nor a
 * save worth showing (e.g. Smite Evil's bare "Use" activation). `dcOverride`
 * passes through to {@link formatSaveLabel} (see `deriveResourcePools`'s doc
 * comment on `abilityDCs`).
 */
/**
 * A copy of `feature` with its actions' damage and save-DC formulas replaced
 * by the channel variant's (see `channel-variants.ts`), or `feature`
 * unchanged when no formula override applies. The DC substitution matters
 * for the detail line's fallback path (a caller that didn't thread
 * `abilityDCs` evaluates the action's own `dcFormula`); the headline DC
 * panel gets the same substitution in `ability-dcs.ts`.
 */
function withChannelVariantFormulas(
  feature: ClassFeature,
  variant: ChannelVariantDef | undefined,
): ClassFeature {
  if ((!variant?.damageFormula && !variant?.dcFormula) || !feature.actions) return feature;
  return {
    ...feature,
    actions: feature.actions.map((a) => ({
      ...a,
      ...(variant.damageFormula &&
        a.damage && { damage: { ...a.damage, formula: variant.damageFormula } }),
      ...(variant.dcFormula &&
        a.save?.dcFormula && { save: { ...a.save, dcFormula: variant.dcFormula } }),
    })),
  };
}

function actionBasedDetail(
  feature: ClassFeature,
  data: RollData,
  dcOverride?: number,
): string | undefined {
  const actions = feature.actions;
  if (!actions || actions.length === 0) return undefined;
  const action = pickPrimaryAction(actions);
  if (!action) return undefined;

  const damageLabel = formatDamageLabel(action, data);
  const saveLabel = action.save ? formatSaveLabel(action.save, data, dcOverride) : null;

  if (damageLabel && saveLabel) return `${damageLabel} (${saveLabel})`;
  return damageLabel ?? saveLabel ?? undefined;
}

/**
 * Arcane Reservoir's daily refill, clean-room from Advanced Class Guide p. 12:
 * "the arcanist's arcane reservoir can hold a maximum amount of magical energy
 * equal to 3 + the arcanist's level. Each day, when preparing spells, the
 * arcanist's arcane reservoir fills with raw magical energy, gaining a number
 * of points equal to 3 + 1/2 her arcanist level. Any points she had from the
 * previous day are lost."
 *
 * Base refill = 3 + floor(level / 2), strictly below the 3 + level cap.
 *
 * Extra Reservoir (feats.json: "You gain three more points in your arcane
 * reservoir, and the maximum number of points in your arcane reservoir
 * increases by that amount") reads as adding its +3 to BOTH the current/daily
 * points AND the max — i.e. `featBonus` (already folded into `poolMax` by the
 * caller) applies to the refill too, not just the cap. Clamped to `poolMax`
 * as a defensive floor (mathematically refill <= cap always holds: 3 +
 * floor(level/2) + featBonus <= 3 + level + featBonus for level >= 0).
 */
function arcaneReservoirRestValue(classLevel: number, featBonus: number, poolMax: number): number {
  const refill = 3 + Math.floor(classLevel / 2) + featBonus;
  return Math.min(refill, poolMax);
}

/**
 * Sum, per class-feature tag, how much `doc.build.feats` PLUS
 * `doc.build.extraFeats` raises that feature's derived pool max (see
 * `FEAT_POOL_EFFECTS`). A feat taken multiple times (e.g. two copies of Extra
 * Reservoir — the primary in `doc.build.feats`, a 2nd+ instance in
 * `doc.build.extraFeats`; see the `apps/web/src/model/doc.ts`
 * `addFeatInstance` and `model/repeatableFeats.ts`'s curated repeatable set)
 * contributes its `maxDelta` once per occurrence, matching the feats' own
 * "stacks" wording.
 *
 * `FeatPoolEffect.featureTag` may be a single tag or an array of tags (e.g.
 * Extra Lay On Hands' bonus targets BOTH `layOnHands` and
 * `touchOfCorruption`, since RAW it boosts whichever of the two class
 * features the character actually has — a paladin's Lay on Hands, or
 * an antipaladin's Touch of Corruption). The bonus is recorded under every
 * listed tag; the caller below only ever looks up the ONE tag matching a real
 * granted feature, so recording it under all candidate tags is harmless for
 * the common case (a character has at most one of the mutually-exclusive class
 * features) and only double counts in the unmodeled edge case of a character
 * somehow having both.
 */
function collectFeatPoolBonuses(
  doc: CharacterDoc,
  refData: RefData,
  abilities?: Record<string, AbilityView>,
): Map<string, number> {
  const bonuses = new Map<string, number>();
  for (const slug of characterFeatSlugs(doc, refData)) {
    const effect = FEAT_POOL_EFFECTS[slug];
    if (!effect) continue;
    const delta =
      typeof effect.maxDelta === "number"
        ? effect.maxDelta
        : Math.max(effect.maxDelta.min, abilities?.[effect.maxDelta.abilityMod]?.mod ?? 0);
    const tags = Array.isArray(effect.featureTag) ? effect.featureTag : [effect.featureTag];
    for (const tag of tags) {
      bonuses.set(tag, (bonuses.get(tag) ?? 0) + delta);
    }
  }
  return bonuses;
}

/**
 * Feats whose vendored `uses.maxFormula` makes THEM a resource pool, exactly
 * like a class feature — Combat Reflexes (`1 + max(0, @abilities.dex.mod)`
 * AoOs/round), Alignment Channel / Command Undead (`3 + @abilities.cha.mod`
 * uses/day), Improved Iron Will / Improved Great Fortitude / Improved
 * Lightning Reflexes (flat `1`/day reroll), Quicken Spell-Like Ability
 * (`3`/day), Caster's Champion (`3`/day), Wingover (`1`/round), Combat Vigor
 * (`@abilities.con.baseMod`/day), Blazing Aura (`@skills.kpl.rank`/day), Spit
 * Venom (`1 + floor(@attributes.hd.total / 3)` charges) — 12 feats in the
 * current vendored slice.
 *
 * Evaluated against the CHARACTER-level `rollData` (built once by the
 * caller), not a per-class `featureRollData` — feat formulas reference
 * `@abilities.*` / `@attributes.hd.total` / `@skills.*.rank` directly; feats
 * have no "granting class" for a `@class.unlevel`-style override to make
 * sense of. Pool id = feat id, so a feat listed more than once in
 * `doc.build.feats` (the "manually-added duplicates" budget door — see
 * `model/feats.ts`) still produces exactly ONE pool, not one per copy — RAW
 * none of these 12 are "you can take this feat multiple times, effects
 * stack" feats (contrast `FEAT_POOL_EFFECTS`'s Extra Rage/Extra Ki/…), so
 * there is no stacking behavior to preserve here.
 *
 * `classTag` is the synthetic marker `"feat"` (never a real class tag) — the
 * tracker's resource row doesn't currently render `classTag` at all, but a
 * fake class name would be actively wrong if that ever changes, so a feat
 * gets an honest origin marker instead of borrowing the wrong class.
 */
function deriveFeatResourcePools(
  doc: CharacterDoc,
  refData: RefData,
  rollData: RollData,
): DerivedResourcePool[] {
  const pools: DerivedResourcePool[] = [];
  const seen = new Set<string>();

  for (const featId of doc.build.feats ?? []) {
    if (seen.has(featId)) continue;
    const feat = refData.feats[featId];
    const formula = feat?.uses?.maxFormula;
    if (!feat || !formula) continue;
    seen.add(featId);

    let max: number | null;
    try {
      max = tryEvaluateFormula(formula, rollData);
    } catch {
      continue;
    }
    if (max === null || Number.isNaN(max) || max <= 0) continue;

    const truncatedMax = Math.trunc(max);
    pools.push({
      id: feat.id,
      name: feat.name,
      max: truncatedMax,
      restValue: truncatedMax,
      per: feat.uses?.per,
      classTag: "feat",
      linkedBuffIds: [],
    });
  }

  return pools;
}

/**
 * Alternate racial traits whose benefit is metered rather than always-on
 * (Sylph's Storm in the Blood: 2 hp of fast healing per level per day) — the
 * `AlternateRacialTrait.resourcePool` counterpart to a class feature's
 * `uses.maxFormula`. Alternates aren't vendored (see `racial-traits.ts`), so
 * the formula is hand-authored on the trait itself and evaluated against the
 * CHARACTER-level `rollData`, like the feat scan above: racial pools scale
 * with character level, not any one class's.
 *
 * Gated on the trait's `race` matching the character's current race — a stale
 * id left behind by a race change grants nothing, matching `collect.ts` and
 * `model/racialTraits.ts`. Pool id = the trait's slug; `classTag` is the
 * synthetic marker `"racial"` (never a real class tag), same honest-origin
 * posture as the feat pools' `"feat"`.
 */
function deriveRacialTraitResourcePools(
  doc: CharacterDoc,
  refData: RefData,
  rollData: RollData,
): DerivedResourcePool[] {
  const raceName = refData.races[doc.identity.race]?.name;
  if (!raceName) return [];

  const pools: DerivedResourcePool[] = [];
  const seen = new Set<string>();

  for (const id of doc.build.racialTraits ?? []) {
    if (seen.has(id)) continue;
    const trait = RACIAL_TRAITS[id];
    if (!trait || trait.race !== raceName || !trait.resourcePool) continue;
    seen.add(id);

    let max: number | null;
    try {
      max = tryEvaluateFormula(trait.resourcePool.usesFormula, rollData);
    } catch {
      continue;
    }
    if (max === null || Number.isNaN(max) || max <= 0) continue;

    const truncatedMax = Math.trunc(max);
    pools.push({
      id: trait.id,
      name: trait.name,
      max: truncatedMax,
      restValue: truncatedMax,
      per: trait.resourcePool.per,
      classTag: "racial",
      detail: trait.resourcePool.detail,
      linkedBuffIds: [],
    });
  }

  return pools;
}

/**
 * The vendored catalog's counterpart to the hand-authored scan above: a
 * `RefData.racialTraits` entry whose `uses.maxFormula` makes IT a pool —
 * mostly heritage spell-like abilities (Plumekith's *see invisibility* 1/day,
 * Angelkin's *alter self*), plus metered defenses like the tiefling heritages'
 * resistances. Same character-level `rollData`, same race gate, and the same
 * synthetic `"racial"` `classTag` as the hand-authored pools; the two scans
 * can't collide on a pool id because `availableVendoredRacialTraits` keeps a
 * vendored entry out of the picker when a hand-authored one covers the same
 * trait.
 */
function deriveVendoredRacialTraitResourcePools(
  doc: CharacterDoc,
  refData: RefData,
  rollData: RollData,
): DerivedResourcePool[] {
  const raceName = refData.races[doc.identity.race]?.name;
  if (!raceName) return [];

  const pools: DerivedResourcePool[] = [];
  const seen = new Set<string>();

  for (const id of doc.build.vendoredRacialTraits ?? []) {
    if (seen.has(id)) continue;
    const trait = refData.racialTraits[id];
    const formula = trait?.uses?.maxFormula;
    if (!trait || !formula || !trait.race.includes(raceName)) continue;
    seen.add(id);

    let max: number | null;
    try {
      max = tryEvaluateFormula(formula, rollData);
    } catch {
      continue;
    }
    if (max === null || Number.isNaN(max) || max <= 0) continue;

    const truncatedMax = Math.trunc(max);
    pools.push({
      id: trait.id,
      name: trait.name,
      max: truncatedMax,
      restValue: truncatedMax,
      per: trait.uses?.per,
      classTag: "racial",
      linkedBuffIds: [],
    });
  }

  return pools;
}

/**
 * Character traits carrying a vendored `uses.maxFormula` (~290 of the 1,998
 * vendored `RefData.traits`, mostly campaign/faction traits like "A Sure
 * Thing" — a once-per-day reroll) — the `Trait.uses` counterpart to a racial
 * trait's `uses.maxFormula` above. Resolved through `resolveTraitDef` (the
 * hand-authored/vendored merge `collect.ts` already uses) rather than reading
 * `refData.traits` directly, so a hand-authored trait id (never carries
 * `uses`) is a harmless no-op instead of a special case. Same character-level
 * `rollData` as the feat/racial-trait scans (traits carry no "granting class"
 * either). Pool id = the trait's id; `classTag` is the synthetic marker
 * `"trait"` (never a real class tag), same honest-origin posture as
 * `"feat"`/`"racial"`.
 */
function deriveTraitResourcePools(
  doc: CharacterDoc,
  refData: RefData,
  rollData: RollData,
): DerivedResourcePool[] {
  const pools: DerivedResourcePool[] = [];
  const seen = new Set<string>();

  for (const id of doc.build.traits ?? []) {
    if (seen.has(id)) continue;
    const trait = resolveTraitDef(id, refData);
    const formula = trait?.uses?.maxFormula;
    if (!trait || !formula) continue;
    seen.add(id);

    let max: number | null;
    try {
      max = tryEvaluateFormula(formula, rollData);
    } catch {
      continue;
    }
    if (max === null || Number.isNaN(max) || max <= 0) continue;

    const truncatedMax = Math.trunc(max);
    pools.push({
      id: trait.id,
      name: trait.name,
      max: truncatedMax,
      restValue: truncatedMax,
      per: trait.uses?.per,
      classTag: "trait",
      linkedBuffIds: [],
    });
  }

  return pools;
}

/**
 * Foundry's `@resources.<tag>` roll-data slice, for vendored note text like
 * "[[@resources.grit.value]]" (`apps/web/src/model/inlineRolls.ts`) — maps
 * each derived pool's granting-item NAME (via `resourceTagSlug`) to its LIVE
 * remaining/max, read from `doc.live.resources`. Kept OUT of `buildRollData`
 * itself (`rolldata.ts`) so the engine's general-purpose roll-data builder
 * stays independent of pool derivation — a caller who only needs ability/
 * skill/class context never pays for a `deriveResourcePools` pass just to get
 * one. The web app's `RollDataProvider` calls this to augment `buildRollData`'s
 * output; nothing in the engine itself consumes it (a pool's OWN
 * `uses.maxFormula` referencing `@resources.*` is deliberately skipped, not
 * resolved — see `deriveResourcePools`'s comment on why a linked formula
 * must not become a counted pool). A pool name that slugs to a tag another pool already
 * claimed keeps whichever pool came first in `pools` — shouldn't happen with
 * real vendored data (every granting item has a distinct name), kept
 * defensive rather than silently overwritten.
 */
export function resourcePoolRollDataResources(
  pools: readonly DerivedResourcePool[],
  doc: CharacterDoc,
): Record<string, { value: number; max: number }> {
  const resources: Record<string, { value: number; max: number }> = {};
  for (const pool of pools) {
    const tag = resourceTagSlug(pool.name);
    if (tag in resources) continue;
    const used = doc.live.resources[pool.id]?.used ?? 0;
    resources[tag] = { value: Math.max(0, pool.max - used), max: pool.max };
  }
  return resources;
}
