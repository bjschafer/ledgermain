/**
 * Pure feat-related computations and transitions. No DOM, no React — testable as
 * plain functions.
 *
 * Expected feat count formula (PF1 CRB):
 *   1 at character level 1
 *   + 1 per odd character level beyond 1 (i.e. at levels 3, 5, 7, ...)
 *   + 1 if the character's race is Human (bonus feat at 1st level)
 *   + Class bonus feats: every granted, resolved class feature whose `changes`
 *     include a `target === "bonusFeats"` entry contributes its evaluated
 *     formula value (e.g. Fighter's "1 + floor(@class.unlevel / 2)", Wizard's
 *     "floor(@class.unlevel / 5)" Arcane School feats, Sorcerer's
 *     "floor((@class.unlevel - 1) / 6)" bloodline feats — plus any other
 *     vendored class features that grant a bonus feat slot).
 *
 * Fixed feat grants vs. bonus feat SLOTS: a `bonusFeats` feature whose name
 * matches a real feat in RefData (Wizard's "Scribe Scroll", Sorcerer's
 * "Eschew Materials") is a *specific* feat the class hands the character —
 * not a free slot the player fills. Those are surfaced via `grantedFeats()`
 * (the UI shows them as read-only "granted" entries) and are EXCLUDED from
 * the expected-count budget; features with no matching feat name ("Bonus
 * Feats (FGT)", "Bloodline Feat (SOR)") remain player-choice slots counted
 * by `expectedFeatCount`. Some class features are named DIFFERENTLY than the
 * specific feat they grant (Monk's "Unarmed Strike" grants "Improved Unarmed
 * Strike", warpriest's "Focus Weapon" grants "Weapon Focus"); those resolve
 * through `FEATURE_NAME_OVERRIDES` or the feature's own `grantsBuffs` link —
 * see `grantedFeatIdOf`.
 *
 * Only "Human" by race name grants the racial bonus feat here. Half-Elves receive
 * Skill Focus as a specific racial feat (Adaptability), which is not a free feat
 * selection, so they are not counted. Half-Orcs have no bonus feat trait.
 */

import type { CharacterDoc, ContextNote, Feat, RefData } from "@pf1/schema";
import {
  activeArchetypeSwaps,
  archetypeFeaturesOf,
  buildRollData,
  classByTag,
  classFeatureLevel,
  ENERGY_TYPES,
  featNameSlug,
  type GrantedFeat,
  grantedFeatIdOf,
  grantedFeats,
  KINETIC_BLAST_WEAPON_GROUP,
  replacedTierLevels,
  resolveArchetypeFeatureEffect,
  resolveFeatEffect,
  ROGUE_TALENTS,
  SITUATIONAL_FEAT_EFFECTS,
  type RollData,
  tryEvaluateFormula,
} from "@pf1/engine";

import { parentBloodlineTagOf } from "./doc.js";
import { SKILL_NAMES, skillName } from "./names.js";
import type { PrereqResult } from "./prereqs.js";
import type { PreviewHints } from "./sheetDelta.js";
import { effectiveCombatStyleId } from "./ranger.js";
import { suppressedRaceTargets } from "./racialTraits.js";

/** `"craft" | "perform" | "profession"` -> the `skillRanks` id prefix it enumerates. */
const SKILL_FAMILY_PREFIX: Readonly<Record<string, string>> = {
  craft: "crf",
  perform: "prf",
  profession: "pro",
};

/**
 * The bare `SKILL_NAMES` ids for the three parameterized families
 * (`"crf"`/`"prf"`/`"pro"`) — umbrella rows, not skills a character can
 * actually roll on their own, so `featChoiceOptions("skill", ...)` excludes
 * them in favor of the character's own named instances.
 */
const SKILL_FAMILY_BASE_IDS = new Set(Object.values(SKILL_FAMILY_PREFIX));

/** The character's own `skillRanks` instances of one parameterized family, sorted by display name. */
function skillFamilyInstances(
  doc: CharacterDoc | undefined,
  familyPrefix: string,
): { id: string; name: string }[] {
  if (!doc) return [];
  return Object.keys(doc.build.skillRanks ?? {})
    .filter((id) => id.startsWith(`${familyPrefix}.`))
    .map((id) => ({ id, name: skillName(id) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Total character level (sum of all class levels). */
function totalLevel(doc: CharacterDoc): number {
  return doc.identity.classes.reduce((sum, c) => sum + c.level, 0);
}

/**
 * Fixed feat grants live in `@pf1/engine`'s `granted-feats.ts`, which also
 * folds them into the doc `compute()` reads so a granted feat moves numbers
 * like a chosen one. Re-exported here because this module is where the rest
 * of the app looks for anything feat-shaped.
 */
export { grantedFeats, type GrantedFeat };

/** feat name (lowercased, trimmed) -> feat id, for fixed-grant detection. */
function featIdByName(refData: RefData): Map<string, string> {
  const map = new Map<string, string>();
  for (const feat of Object.values(refData.feats)) {
    map.set(feat.name.trim().toLowerCase(), feat.id);
  }
  return map;
}

/**
 * A typed restriction on which feats may fill a class-granted bonus-feat slot
 * (Fighter combat feats, Wizard metamagic/item creation/Spell Mastery, etc;
 * Ranger combat style / Sorcerer bloodline / Monk limited lists). `"generic"`
 * means unrestricted — the earlier behavior, and the fallback for any
 * `bonusFeats`-granting feature this module doesn't yet recognize (never
 * regresses an unrecognized feature to *zero* slots).
 */
export type FeatSlotType =
  | { kind: "generic" }
  | { kind: "combat" }
  | { kind: "brawlerCombat" }
  | { kind: "wizardBonus" }
  | { kind: "magusBonus" }
  | { kind: "combatStyle"; style: string }
  | { kind: "bloodline"; bloodline: string }
  | { kind: "bloodragerBloodline"; bloodline: string }
  | { kind: "monkList" };

export const GENERIC_SLOT: FeatSlotType = { kind: "generic" };

/** A typed, class-granted bonus-feat slot contribution — see `classBonusFeatSlots`. */
export interface ClassFeatSlot {
  type: FeatSlotType;
  count: number;
  /** Display source, e.g. "Fighter", "Ranger combat style". */
  source: string;
}

/**
 * Base-class `bonusFeats`-granting feature name (trimmed/lowercased) -> the
 * slot type its free slots restrict to, plus a display source label. Ranger's
 * combat style and Sorcerer's bloodline resolve against the character's own
 * choice (`doc.build.combatStyle` / `sorcererBloodline`); absent either
 * choice, the slots stay generic (unrestricted) rather than inventing a
 * restriction the player hasn't picked yet.
 */
function baseFeatureSlotType(
  featureName: string,
  doc: CharacterDoc,
  refData: RefData,
): { type: FeatSlotType; source: string } {
  switch (featureName) {
    case "bonus feats (fgt)":
      return { type: { kind: "combat" }, source: "Fighter" };
    // Kept as its own `brawlerCombat` kind rather than folded into Fighter's
    // "combat" (unlike Crusader's broad approximation further below, which
    // deliberately merges) — a brawler can later swap ONE specific bonus feat
    // for another (ACG, Bonus Combat Feats), so the player needs this group
    // visually distinct even on a fighter/brawler multiclass, not merged into
    // a shared bucket.
    case "bonus combat feats (bra)":
      return { type: { kind: "brawlerCombat" }, source: "Brawler" };
    case "bonus feats (wiz)":
      return { type: { kind: "wizardBonus" }, source: "Wizard" };
    case "bonus feats (mag)":
      return { type: { kind: "magusBonus" }, source: "Magus" };
    case "bonus feat (mnk)":
      return { type: { kind: "monkList" }, source: "Monk" };
    case "bloodline feat (sor)": {
      // The bloodline feat LIST is always the base bloodline's (RAW, see
      // `SorcererBloodlineMutation` doc comment) — a wildblooded mutation id
      // resolves back to its parent tag before restricting the slot, so
      // `BLOODLINES[type.bloodline]` (consumed by `featEligibleForSlot`)
      // still finds the hand-authored `bonusFeatSlugs` list.
      const bloodline = doc.build.sorcererBloodline
        ? parentBloodlineTagOf(refData, doc.build.sorcererBloodline)
        : undefined;
      return bloodline
        ? { type: { kind: "bloodline", bloodline }, source: "Sorcerer bloodline" }
        : { type: GENERIC_SLOT, source: "Sorcerer bloodline (choose a bloodline to restrict)" };
    }
    case "bloodline feat (blo)": {
      // Bloodrager's own "Bloodline Feat (BLO)" class feature — same shape as
      // sorcerer's above, but resolved against `doc.build.bloodragerBloodline`
      // / `BLOODRAGER_BLOODLINES` (a distinct table — bloodrager bonus-feat
      // lists differ from the same-named sorcerer bloodline's list; see
      // `bloodrager- bloodlines.ts`'s doc comment).
      const bloodline = doc.build.bloodragerBloodline;
      return bloodline
        ? { type: { kind: "bloodragerBloodline", bloodline }, source: "Bloodrager bloodline" }
        : { type: GENERIC_SLOT, source: "Bloodrager bloodline (choose a bloodline to restrict)" };
    }
    case "combat style feat": {
      // `effectiveCombatStyleId` (not the raw `doc.build.combatStyle` field)
      // so an archetype-locked style is honored even if the stored field is
      // stale — see `rangerStyleRestriction`. In practice this base-feature
      // case is only reached for a ranger with NO style-locking archetype:
      // every archetype in `RANGER_ARCHETYPE_STYLE_RULES` that locks or
      // suppresses the style also reflavors this exact class feature, which
      // suppresses its base grant via the normal paired-swap mechanism
      // (`activeArchetypeSwaps`) before this function ever runs.
      const style = effectiveCombatStyleId(doc);
      return style
        ? { type: { kind: "combatStyle", style }, source: "Ranger combat style" }
        : { type: GENERIC_SLOT, source: "Ranger combat style (choose a style to restrict)" };
    }
    default:
      return { type: GENERIC_SLOT, source: "Class bonus feat" };
  }
}

/**
 * Hand-authored archetype-feature-id (`ArchetypeFeature.id`) -> slot type for
 * the archetype-granted `bonusFeats` reflavors in `ARCHETYPE_FEATURE_EFFECTS`
 * (`archetype-effects.ts`) that this module can type more precisely than
 * "generic". Each ranger combat-style archetype here is locked to one exact
 * style (see `RANGER_ARCHETYPE_STYLE_RULES` in `model/ranger.ts` for the
 * authoritative rule each of these mirrors, and `@pf1/engine` `ranger.ts`'s
 * `COMBAT_STYLES` for the "elemental"/"aquatic-prowess" archetype-exclusive
 * style trees authored for Elemental Envoy/Wave Warden). Crusader's restricted
 * armor/shield/weapon list is approximated with the broad `combat` type
 * (unrelated to ranger styles).
 *
 * NOT listed here (by design, not oversight):
 *  - `ranger:toxophilite:combat-style-feat:2` — Toxophilite offers a real
 *    choice between two styles (archery or crossbow), so it can't be a
 *    static entry; see `toxophiliteSlotType` below, consulted first in the
 *    walk.
 *  - Trophy Hunter / Poison Darter — both fully replace the combat-style
 *    bonus-feat mechanism with an unrelated subsystem (gunslinger grit/deeds,
 *    rogue talents/alchemist discoveries) this project doesn't model as a
 *    feat list; their `bonusFeats` grant (if `archetype-effects.ts` models
 *    one) correctly falls back to `GENERIC_SLOT`, matching
 *    `RANGER_ARCHETYPE_STYLE_RULES`'s `suppressed` rule for them.
 *  - Sword-Devil's "Second Combat Style" (11th level) — additive, not
 *    restrictive (see `model/ranger.ts` doc comment); out of scope.
 *
 * Any archetype `bonusFeats` grant NOT listed here (and not resolved by
 * `toxophiliteSlotType`) falls back to `GENERIC_SLOT` in the walk below.
 */
const ARCHETYPE_SLOT_TYPES: Readonly<Record<string, { type: FeatSlotType; source: string }>> = {
  "ranger:bow-nomad:combat-style-feat:2": {
    type: { kind: "combatStyle", style: "archery" },
    source: "Bow Nomad (archery)",
  },
  "ranger:hooded-champion:combat-style-feat:2": {
    type: { kind: "combatStyle", style: "archery" },
    source: "Hooded Champion (archery)",
  },
  "ranger:horse-lord:combat-style-feat:2": {
    type: { kind: "combatStyle", style: "mounted-combat" },
    source: "Horse Lord (mounted combat)",
  },
  "ranger:ilsurian-archer:combat-style-feat:2": {
    type: { kind: "combatStyle", style: "archery" },
    source: "Ilsurian Archer (archery)",
  },
  "ranger:shapeshifter:combat-style-feat:2": {
    type: { kind: "combatStyle", style: "natural-weapon" },
    source: "Shapeshifter (natural weapon)",
  },
  "ranger:stormwalker:combat-style-feat:2": {
    type: { kind: "combatStyle", style: "archery" },
    source: "Stormwalker (archery)",
  },
  "ranger:elemental-envoy:combat-style-feat:2": {
    type: { kind: "combatStyle", style: "elemental" },
    source: "Elemental Envoy (elemental)",
  },
  "ranger:wave-warden:aquatic-prowess-feat:2": {
    type: { kind: "combatStyle", style: "aquatic-prowess" },
    source: "Wave Warden (aquatic prowess)",
  },
  "cleric:crusader:bonus-feat:1": {
    type: { kind: "combat" },
    source: "Crusader (armor/shield/weapon list)",
  },
};

/**
 * Toxophilite's slot type follows the player's own `doc.build.combatStyle`
 * pick (narrowed to `archery`/`crossbow` by `RangerPicker`) rather than a
 * static constant, since the archetype offers a real choice between the two
 * rather than locking to one. Returns `undefined` (falling back to
 * `GENERIC_SLOT` in the walk below) for any other feature id, or when the
 * stored style isn't one of the two allowed ids yet.
 */
function toxophiliteSlotType(
  featureId: string,
  doc: CharacterDoc,
): { type: FeatSlotType; source: string } | undefined {
  if (featureId !== "ranger:toxophilite:combat-style-feat:2") return undefined;
  const styleId = doc.build.combatStyle;
  if (styleId !== "archery" && styleId !== "crossbow") return undefined;
  return { type: { kind: "combatStyle", style: styleId }, source: `Toxophilite (${styleId})` };
}

/**
 * Typed decomposition of every "bonusFeats"-targeting change from the
 * character's granted, resolved class features (and archetype reflavors) — the
 * free SLOTS a class hands out. Fixed feat grants (name matches a feat; see
 * `grantedFeats`) are skipped, since the specific feat is auto-applied rather
 * than budgeted. Mirrors the granted-feature walk in `collect.ts`: each class
 * feature's formula is evaluated with `@class.unlevel`/`@class.level` bound to
 * *that* class's level.
 *
 * Archetype-aware, matching `collect.ts`'s two adjustments:
 *   1. A base-class feature swapped out by an active archetype (e.g. a ranger
 *      archetype that trades Combat Style Feat for a companion) no longer
 *      contributes its `bonusFeats` slots — the swap is gated on the
 *      character's current level in that class via `activeArchetypeSwaps`.
 *   2. Archetype features carrying a hand-authored `bonusFeats` effect in
 *      `ARCHETYPE_FEATURE_EFFECTS` (e.g. the six ranger combat-style reflavors
 *      that re-grant an identical count) DO contribute — so an archetype that
 *      replaces a slot-granting feature with an equivalent one nets zero, and
 *      one that replaces it with nothing correctly loses the slots.
 *
 * `classBonusFeats` (the plain count used by `expectedFeatCount`) is just the
 * sum of this list's `count`s, clamped to zero.
 */
export function classBonusFeatSlots(doc: CharacterDoc, refData: RefData): ClassFeatSlot[] {
  const rollData = buildRollData(doc, refData);
  const byName = featIdByName(refData);
  const archetypeSwaps = activeArchetypeSwaps(doc, refData);
  const out: ClassFeatSlot[] = [];

  for (const cls of doc.identity.classes) {
    const classDef = classByTag(refData, cls.tag);
    if (!classDef) continue;
    const featureLevel = classFeatureLevel(doc, cls.tag);
    const featureRollData: RollData = {
      ...rollData,
      class: { level: featureLevel, unlevel: featureLevel },
    };
    // Single bonus-feat instances traded away by an active archetype
    // (Eldritch Guardian's Familiar takes the 1st-level slot, warpriest
    // Divine Commander features each take one named-level slot, ...) —
    // subtracted from this class's slot counts below. See
    // `archetype-tier-replacements.ts` in @pf1/engine.
    let replacedSlots = replacedTierLevels(doc, refData, "bonus feat", cls.tag).size;
    for (const grant of classDef.features) {
      if (grant.level > featureLevel || !grant.resolved) continue;
      // Swapped out by an active archetype — its slots no longer count.
      if (archetypeSwaps.has(grant.uuid)) continue;
      const feature = refData.classFeatures[grant.featureId];
      if (!feature) continue;
      // Fixed feat grant, not a slot — handled by grantedFeats().
      if (grantedFeatIdOf(feature, byName, refData)) continue;
      // Rogue (Unchained)'s "Rogue's Edge (UC)" — vendored-data bug: its
      // `changes[]` carries a `bonusFeats` formula
      // (`floor(@class.unlevel / 5)`), but the published ability grants "skill
      // unlock powers" for a chosen skill at 5th/10th/15th/20th level —
      // nothing about bonus feats. Skill unlocks have their own budget
      // (`build.rogueSkillUnlocks`), but this spurious count must not inflate
      // the feat-slot budget. Excluded by name, same shape as the fixed-grant
      // skip above.
      if (feature.name.trim().toLowerCase() === "rogue's edge (uc)") continue;
      for (const ch of feature.changes ?? []) {
        if (ch.target !== "bonusFeats") continue;
        let value: number | null;
        try {
          value = tryEvaluateFormula(ch.formula, featureRollData);
        } catch {
          continue;
        }
        if (value === null || Number.isNaN(value)) continue;
        let count = Math.trunc(value);
        if (count > 0 && replacedSlots > 0) {
          const cut = Math.min(count, replacedSlots);
          count -= cut;
          replacedSlots -= cut;
        }
        if (count === 0) continue;
        const { type, source } = baseFeatureSlotType(
          feature.name.trim().toLowerCase(),
          doc,
          refData,
        );
        out.push({ type, count, source });
      }
    }
  }

  // Archetype-granted bonus-feat slots (extended by the machine-extracted
  // table via `resolveArchetypeFeatureEffect`) — gated the same way as the
  // base features above: the granting class's level must reach the archetype
  // feature's `level`.
  for (const archetypeId of doc.build.archetypes ?? []) {
    const archetype = refData.archetypes[archetypeId];
    if (!archetype) continue;
    const clsLevel = classFeatureLevel(doc, archetype.classTag);
    const archRollData: RollData = { ...rollData, class: { level: clsLevel, unlevel: clsLevel } };
    for (const f of archetypeFeaturesOf(refData, archetypeId)) {
      if (f.level > clsLevel) continue;
      const entry = resolveArchetypeFeatureEffect(f.id)?.effect;
      if (!entry) continue;
      for (const ch of entry.changes) {
        if (ch.target !== "bonusFeats") continue;
        let value: number | null;
        try {
          value = tryEvaluateFormula(ch.formula, archRollData);
        } catch {
          continue;
        }
        if (value === null || Number.isNaN(value)) continue;
        const count = Math.trunc(value);
        if (count === 0) continue;
        const known = ARCHETYPE_SLOT_TYPES[f.id] ?? toxophiliteSlotType(f.id, doc);
        out.push(known ? { ...known, count } : { type: GENERIC_SLOT, count, source: f.name });
      }
    }
  }

  // Rogue talents that grant a generic bonus-feat SLOT ("Combat Trick"; see
  // `ROGUE_TALENTS[id].bonusFeatSlot` in `@pf1/engine` `rogue-talents.ts`),
  // one slot per instance taken. `build.rogueTalents` is a de-duped id list
  // (same as `witchHexes`/`monkKiPowers`), so Combat Trick can only be taken
  // once here — matches the RAW rule that a rogue talent may not be selected
  // twice unless it specifically says otherwise.
  for (const talentId of doc.build.rogueTalents ?? []) {
    const talent = ROGUE_TALENTS[talentId];
    if (!talent?.bonusFeatSlot) continue;
    out.push({ type: GENERIC_SLOT, count: 1, source: `Rogue Talent: ${talent.name}` });
  }

  return out;
}

function classBonusFeats(doc: CharacterDoc, refData: RefData): number {
  const total = classBonusFeatSlots(doc, refData).reduce((sum, slot) => sum + slot.count, 0);
  return Math.max(0, total);
}

/**
 * The number of feats a character is expected to have, given their level,
 * race, and class composition.
 */
export function expectedFeatCount(doc: CharacterDoc, refData: RefData): number {
  return baseFeatSlotCount(doc, refData) + classBonusFeats(doc, refData);
}

/**
 * The unrestricted ("generic") portion of the feat budget: the base level
 * progression, the Human racial bonus feat, and the GM/homebrew addend. Split
 * out from `expectedFeatCount` for `model/featSlots.ts`, which needs this
 * figure separately from the typed class-bonus slots.
 */
export function baseFeatSlotCount(doc: CharacterDoc, refData: RefData): number {
  const charLevel = totalLevel(doc);
  if (charLevel <= 0) return 0;

  // 1 feat at level 1, then +1 every odd level (3, 5, 7, …).
  // Equivalently: ceil(charLevel / 2).
  const baseFeatCount = Math.ceil(charLevel / 2);

  // +1 bonus feat for Human race — unless an alternate racial trait swapped
  // out the Human bonus feat (e.g. Focused Study, which suppresses
  // `bonusFeats`).
  const race = refData.races[doc.identity.race];
  const humanBonus =
    race?.name === "Human" && !suppressedRaceTargets(doc, refData).has("bonusFeats") ? 1 : 0;

  // GM/homebrew addend (see build.gmGrants). Omitted/absent = 0; may be
  // negative (a GM can claw back slots). Added after rules-derived totals so
  // the over-budget check in the builder sees the loosened budget.
  return baseFeatCount + humanBonus + (doc.build.gmGrants?.featSlots ?? 0);
}

/**
 * One taken instance of a feat — the primary (`build.feats`) or a
 * `build.extraFeats` entry (RAW-repeatable feats). `instanceId` is the feat id
 * itself for the primary instance (stable, one primary per `featId`) or the
 * `extraFeats` entry's own id for an extra one.
 */
export interface FeatInstance {
  instanceId: string;
  featId: string;
  choiceId?: string;
  /** False for the primary instance (`build.feats`); true for `build.extraFeats` entries. */
  isExtra: boolean;
}

/**
 * Every feat instance the character has chosen — the primary instance of each
 * `build.feats` entry, followed by every `build.extraFeats` entry — in stable
 * order. Used wherever budget/slot logic or the UI needs to walk instances
 * rather than distinct feat ids (a repeatable feat taken twice counts, and is
 * assignable, as two separate instances).
 */
export function featInstances(doc: CharacterDoc): FeatInstance[] {
  const primary: FeatInstance[] = doc.build.feats.map((featId) => ({
    instanceId: featId,
    featId,
    choiceId: doc.build.featChoices?.[featId],
    isExtra: false,
  }));
  const extra: FeatInstance[] = (doc.build.extraFeats ?? []).map((e) => ({
    instanceId: e.instanceId,
    featId: e.featId,
    choiceId: e.choiceId,
    isExtra: true,
  }));
  return [...primary, ...extra];
}

/** The number of feat instances the character has currently chosen (primary + extra). */
export function chosenFeatCount(doc: CharacterDoc): number {
  return doc.build.feats.length + (doc.build.extraFeats?.length ?? 0);
}

/**
 * Chosen feat INSTANCES that count against the slot budget (every extra
 * instance of a repeatable feat consumes a slot too): manually-added
 * duplicates of class-granted feats (e.g. a wizard who added Scribe Scroll by
 * hand before auto-granting existed) are excluded, so they never eat a slot.
 * Compare this — not `chosenFeatCount` — against `expectedFeatCount`.
 */
export function chosenFeatCountExcludingGranted(doc: CharacterDoc, refData: RefData): number {
  const granted = new Set(grantedFeats(doc, refData).map((g) => g.featId));
  return featInstances(doc).filter((inst) => !granted.has(inst.featId)).length;
}

/**
 * Set or clear the player's choice for a choice-based feat's PRIMARY instance.
 * Pass `null` to clear the choice (e.g. resetting after a mistake). Does not
 * validate that `featId` is present in `doc.build.feats`. For a 2nd+ instance,
 * use `setExtraFeatChoice` instead.
 */
export function setFeatChoice(
  doc: CharacterDoc,
  featId: string,
  choiceId: string | null,
): CharacterDoc {
  const current = doc.build.featChoices ?? {};
  let next: Record<string, string>;
  if (choiceId === null) {
    next = { ...current };
    delete next[featId];
  } else {
    next = { ...current, [featId]: choiceId };
  }
  return { ...doc, build: { ...doc.build, featChoices: next } };
}

/**
 * Set or clear the player's choice for one `build.extraFeats` instance (a 2nd+
 * instance of a repeatable feat, e.g. the second Weapon Focus taken for a
 * different weapon). Pass `null` to clear. A no-op if `instanceId` doesn't
 * match any extra instance.
 */
export function setExtraFeatChoice(
  doc: CharacterDoc,
  instanceId: string,
  choiceId: string | null,
): CharacterDoc {
  const extras = doc.build.extraFeats ?? [];
  const next = extras.map((e) => {
    if (e.instanceId !== instanceId) return e;
    if (choiceId === null) return { instanceId: e.instanceId, featId: e.featId };
    return { ...e, choiceId };
  });
  return { ...doc, build: { ...doc.build, extraFeats: next } };
}

/**
 * Choice-picker kinds the FeatsSection/FeatsPanel UI knows how to render.
 * "skill"/"weapon"/"school" drive a real engine effect for feats registered
 * in FEAT_EFFECTS/FEAT_EFFECTS_EXTRACTED (Weapon Focus, Skill Focus, Spell
 * Focus, ...); "weapon" also appears via the display-only and mechanical
 * maps below. The rest mirror `@pf1/engine`'s `ChoiceFeatEntry.choice.type`:
 *  - "options": a fixed named-option list the entry itself carries (Angelic
 *    Flesh's Brazen/Golden/Silver/Steel) — see `options` below.
 *  - "energy": the shared 5-type vocabulary (`ENERGY_TYPES`).
 */
export type FeatChoiceType = "skill" | "weapon" | "school" | "options" | "energy";

export interface FeatChoiceDescriptor {
  type: FeatChoiceType;
  label: string;
  /** Only set for `type: "options"` — the entry's own fixed option list. */
  options?: readonly { id: string; label: string }[];
}

/**
 * The 8 schools of magic (PF1 CRB) — clean-room list of standard rules
 * category names, not vendored content. Picker options for the "school"
 * choice type (Spell Focus/Greater Spell Focus); ids match the engine's
 * `SPELL_SCHOOLS` keys, i.e. the `spellDC.<school>` target suffixes their
 * `build()` emits.
 */
const SCHOOLS_OF_MAGIC: readonly { id: string; name: string }[] = [
  { id: "abjuration", name: "Abjuration" },
  { id: "conjuration", name: "Conjuration" },
  { id: "divination", name: "Divination" },
  { id: "enchantment", name: "Enchantment" },
  { id: "evocation", name: "Evocation" },
  { id: "illusion", name: "Illusion" },
  { id: "necromancy", name: "Necromancy" },
  { id: "transmutation", name: "Transmutation" },
];

/**
 * Weapon picks that ARE mechanically consumed, just never as a `Change`. Each
 * is read straight off `doc.build.featChoices`/`extraFeats[].choiceId` by an
 * engine module: `proficiency.ts`'s `deriveProficiencies` for the two
 * proficiency picks (feeding the real -4 non-proficient attack penalty),
 * `dex-weapon-feats.ts` for Slashing Grace, `crit-range.ts` for Improved
 * Critical. None of them is a stacking bonus — a set-membership fact, an
 * ability substitution, a rewritten threat range — so none has a `Change` for
 * an entry to `build`.
 *
 * `setFeatChoice`/`doc.build.featChoices` (the storage) and the "one choice
 * per feat id" limitation (see `toggleFeat` in doc.ts — `build.feats` is a
 * de-duped array, so a feat legally takable multiple times, like Weapon Focus
 * or Improved Critical, only ever tracks ONE choice) apply here as everywhere
 * else.
 */
const MECHANICAL_FEAT_CHOICES: Readonly<Record<string, FeatChoiceDescriptor>> = {
  "martial-weapon-proficiency": { type: "weapon", label: "Weapon" },
  "exotic-weapon-proficiency": { type: "weapon", label: "Weapon" },
  // Improved Critical doubles the chosen weapon's threat range, which rewrites
  // the crit line rather than adding to a total — `@pf1/engine`'s
  // `critThreatRange` reads the pick off `featChoices` and widens the range
  // there (only from the catalog's own range, so it never stacks with keen).
  "improved-critical": { type: "weapon", label: "Weapon Type" },
  // Slashing Grace names its own weapon ("choose one kind of light or
  // one-handed slashing weapon"), and `@pf1/engine`'s `dexWeaponFeatSources`
  // reads the pick straight off `featChoices` to swap that weapon's damage
  // line to Dexterity. Like the proficiency picks above it's a substitution,
  // not a stacking bonus, so it never routes through `resolveFeatEffect`.
  "slashing-grace": { type: "weapon", label: "Weapon" },
};

/**
 * Returns the choice descriptor for the feat with the given name, or `null`
 * if the feat has no player choice. Three sources, checked in order:
 *  1. An engine-wired choice (Weapon Focus, Skill Focus, Greater Weapon
 *     Focus, Master Craftsman, ...) via `resolveFeatEffect` — its `build()`
 *     emits a real Change once a choice is stored.
 *  2. `MECHANICAL_FEAT_CHOICES` — a choice consumed outside the Change
 *     pipeline (Martial/Exotic Weapon Proficiency, Slashing Grace, Improved
 *     Critical).
 * The descriptor drives the UI picker rendered in FeatsSection/FeatsPanel.
 */
export function featChoiceDescriptor(featName: string): FeatChoiceDescriptor | null {
  const resolved = resolveFeatEffect(featNameSlug(featName));
  if (resolved && resolved.entry.type === "choice") return resolved.entry.choice;
  const slug = featNameSlug(featName);
  return MECHANICAL_FEAT_CHOICES[slug] ?? null;
}

/**
 * What two derived sheets cannot say about a feat candidate: whether it is
 * locked, needs a pick before it can move a number, or carries prose only.
 * The preview panel uses this to distinguish those outcomes from a plain
 * "no number changes".
 */
export function featPreviewHints(
  feat: Feat,
  res: Pick<PrereqResult, "blocked" | "checks">,
  doc: CharacterDoc,
  removing: boolean,
): PreviewHints {
  if (removing) return {};
  if (res.blocked) {
    return { prereq: res.checks.find((c) => !c.met)!.label };
  }
  const choice = featChoiceDescriptor(feat.name);
  if (choice) {
    const noun =
      choice.type === "weapon"
        ? "a weapon"
        : choice.type === "skill"
          ? "a skill"
          : choice.type === "school"
            ? "a school"
            : choice.type === "energy"
              ? "an energy type"
              : "an option";
    return { missingInput: `Pick ${noun} to see the numbers` };
  }
  const slug = featNameSlug(feat.name);
  if (SITUATIONAL_FEAT_EFFECTS[slug]) {
    return { noChange: "No standing change: it applies when you turn it on for a roll" };
  }
  const resolved = resolveFeatEffect(slug);
  const changes = [
    ...(feat.changes ?? []),
    ...(resolved?.entry.type === "static" ? resolved.entry.changes : []),
  ];
  if (
    (doc.build.weapons ?? []).length === 0 &&
    changes.some(
      (c) => c.target.startsWith("attack.weapon.") || c.target.startsWith("damage.weapon."),
    )
  ) {
    return { missingInput: "Pick a weapon to see the numbers" };
  }
  const numeric =
    changes.length > 0 ||
    feat.uses?.maxFormula != null ||
    (resolved?.entry.type === "static" && (resolved.entry.classSkills?.length ?? 0) > 0);
  if (!numeric) return { rulesTextOnly: true };
  return {};
}

/**
 * Non-mechanical reminders attached to a feat's hand-authored effect entry
 * (`FEAT_EFFECTS`/`FEAT_EFFECTS_EXTRACTED`'s `StaticFeatEntry.contextNotes` in
 * `@pf1/engine` — e.g. Augment Summoning's "+4 Str/+4 Con to summoned
 * creatures"): numbers that live on a summoned creature, an eidolon, or
 * another off-sheet target this engine doesn't track, surfaced as a reminder
 * rather than invented as a PC-sheet Change. Mirrors
 * `AlchemistDiscoveryDef.contextNotes` (`@pf1/engine`'s
 * `alchemist-discoveries.ts`, read directly by `DiscoveryPicker.tsx`) — same
 * "definition-level field, read straight by the UI" shape, since contextNotes
 * never flow through `collect.ts`/`compute()` (they're display-only by
 * construction). Empty for the overwhelming majority of feats (no entry, or
 * an entry with no notes) — never throws on an unresolved feat name.
 */
export function featContextNotes(featName: string): ContextNote[] {
  const resolved = resolveFeatEffect(featNameSlug(featName));
  if (resolved?.entry.type === "static") return resolved.entry.contextNotes ?? [];
  return [];
}

/**
 * Returns the list of selectable options for a given choice type.
 *
 * - "skill": the base skill list (excluding the Craft/Perform/Profession
 *   umbrella rows, which aren't pickable skills on their own), sorted
 *   alphabetically by display name, followed by the character's own
 *   Craft/Perform/Profession instances (also alphabetical) when `doc` is
 *   provided, so a feat that targets any skill (Skill Focus) can land on a
 *   specific Craft/Perform/Profession the player has.
 * - "weapon": the distinct non-empty `group` labels present on `doc.build.weapons`,
 *   sorted alphabetically, plus "kinetic blast" for a kineticist who has chosen
 *   an element ("Kinetic blasts count as a type of weapon for the purpose of
 *   feats such as Weapon Focus" — the one weapon a character can target without
 *   owning one). Returns empty when `doc` is not provided or the character
 *   has no weapons with a group set — the UI renders a soft hint in that case.
 * - "school": the 8 schools of magic, in a fixed traditional order (not
 *   alphabetical — matches how they're conventionally listed in the rules).
 *   `refData` and `doc` are unused; the list is static.
 * - "options": `descriptor`'s own fixed list (Angelic Flesh's named
 *   branches), in the order the entry declares them. Empty without a
 *   `descriptor` (or one whose `options` is unset).
 * - "energy": the shared 5-type vocabulary (`ENERGY_TYPES`), in a fixed
 *   traditional order. `refData` and `doc` are unused.
 * - "craft" | "perform" | "profession": the character's OWN skill instances
 *   of that family (`doc.build.skillRanks` ids prefixed `crf.`/`prf.`/`pro.`),
 *   sorted alphabetically by display name, for a trait's family pick. Empty
 *   when `doc` is not provided or the character has no instance of that
 *   family yet.
 */
export function featChoiceOptions(
  choiceType: string,
  _refData: RefData,
  doc?: CharacterDoc,
  descriptor?: FeatChoiceDescriptor,
): { id: string; name: string }[] {
  if (choiceType === "skill") {
    const baseSkills = Object.entries(SKILL_NAMES)
      .filter(([id]) => !SKILL_FAMILY_BASE_IDS.has(id))
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const familyInstances = Object.values(SKILL_FAMILY_PREFIX)
      .flatMap((prefix) => skillFamilyInstances(doc, prefix))
      .sort((a, b) => a.name.localeCompare(b.name));
    return [...baseSkills, ...familyInstances];
  }
  if (choiceType === "weapon" && doc) {
    const seen = new Set<string>();
    for (const w of doc.build.weapons ?? []) {
      if (w.group) seen.add(w.group);
    }
    // The engine's blast lines match this exact group key, so a Weapon Focus
    // pick here lands on every kinetic blast the character can throw.
    const kineticist = doc.identity.classes.some((c) => c.tag === "kineticist");
    if (kineticist && doc.build.kineticistElement) seen.add(KINETIC_BLAST_WEAPON_GROUP);
    return [...seen].sort().map((g) => ({ id: g, name: g }));
  }
  if (choiceType === "school") {
    return SCHOOLS_OF_MAGIC.map((s) => ({ ...s }));
  }
  if (choiceType === "options") {
    return (descriptor?.options ?? []).map((o) => ({ id: o.id, name: o.label }));
  }
  if (choiceType === "energy") {
    return ENERGY_TYPES.map((e) => ({ id: e.id, name: e.label }));
  }
  const familyPrefix = SKILL_FAMILY_PREFIX[choiceType];
  if (familyPrefix && doc) {
    return skillFamilyInstances(doc, familyPrefix);
  }
  return [];
}

/**
 * The feat's display name, with its chosen target appended when one is set
 * (e.g. "Weapon Focus: Longsword", "Improved Critical: Falchion", "Spell
 * Focus: Evocation") — the rendering requirement, shared by the builder's
 * FeatsSection and the Play-tab FeatsPanel so the two never drift. Falls back
 * to the bare feat name when the feat has no choice descriptor or no choice
 * has been stored yet.
 */
export function featDisplayName(feat: Feat, doc: CharacterDoc, refData: RefData): string {
  return featInstanceDisplayName(feat, doc.build.featChoices?.[feat.id], doc, refData);
}

/**
 * Display name for ONE feat instance, given that instance's own `choiceId`
 * (the primary instance's `featChoices[featId]`, or a `build.extraFeats`
 * entry's `choiceId`) — the same "<name>: <choice>" rendering as
 * `featDisplayName`, generalized to per-instance choices so
 * `FeatsSection`/`FeatsPanel` can render each of a repeatable feat's instances
 * (e.g. "Weapon Focus: Falchion", "Weapon Focus: Longbow") distinctly.
 * `featDisplayName` is a thin wrapper over this for the primary instance.
 */
export function featInstanceDisplayName(
  feat: Feat,
  choiceId: string | undefined,
  doc: CharacterDoc,
  refData: RefData,
): string {
  if (!choiceId) return feat.name;
  const descriptor = featChoiceDescriptor(feat.name);
  if (!descriptor) return feat.name;
  const label =
    featChoiceOptions(descriptor.type, refData, doc, descriptor).find((o) => o.id === choiceId)
      ?.name ?? choiceId;
  return `${feat.name}: ${label}`;
}

/**
 * Display name for a class-GRANTED feat, including the pick the granting text
 * fixed ("Weapon Focus: Rapier" for an inspired blade). A granted feat is
 * rendered read-only with no picker, so without this the row would name a
 * choice-bearing feat with no choice beside it while the engine quietly
 * applied one.
 */
export function grantedFeatLabel(
  granted: GrantedFeat,
  doc: CharacterDoc,
  refData: RefData,
): string {
  const feat = refData.feats[granted.featId];
  if (!feat || granted.choiceId === undefined) return granted.featName;
  return featInstanceDisplayName(feat, granted.choiceId, doc, refData);
}
