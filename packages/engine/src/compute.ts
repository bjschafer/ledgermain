/**
 * `compute(doc, refData) -> DerivedSheet`: the static (no active buffs/conditions)
 * derived character sheet. Passive racial/item/class-feature changes DO feed
 * through the stacking engine here; active buffs and conditions are applied by
 * the live-state collector.
 *
 * Clean-room implementation from the PF1 rules.
 *
 * HP assumptions (documented): maximum hit points at 1st character level; each
 * subsequent level adds the standard rounded average `floor(HD/2) + 1`; Con
 * modifier is added per Hit Die. The favored-class bonus is applied only from the
 * explicit `build.favoredClassBonus` choices (each `"hp"` entry = +1 HP); it is
 * NOT auto-assumed, since the builder collects those choices.
 *
 * If `build.maxHpOverride` is set (a positive integer), it replaces the computed
 * average as `sheet.hp.max`; the rules-average is always exposed as `sheet.hp.auto`
 * so the UI can display it and offer a reset.
 */

import type {
  AbilityId,
  AcComponent,
  ArmorClass,
  BabTier,
  CharacterDoc,
  ConditionalTotal,
  DerivedActiveForm,
  DerivedEncumbrance,
  DerivedProficiencies,
  DerivedSheet,
  DerivedSkill,
  FlurryMode,
  HitPoints,
  ModifierComponent,
  Race,
  RefData,
  ResolvedStat,
  ResolvedWeaponAttack,
  SaveTier,
  SizeId,
  WeaponInstance,
  WeaponManeuvers,
  WornArmor,
} from "@pf1/schema";
import { ABILITY_IDS } from "@pf1/schema";

import { computeAbilityDCs } from "./ability-dcs.js";
import { computeClChecks, computeSpellDCs } from "./spell-dcs.js";
import { computeConcentration } from "./concentration.js";
import { resolveBonusKnownSpells, resolveCastingAdjustments } from "./casting-economy/index.js";
import { deriveSpellLikeAbilities } from "./spell-like-abilities/index.js";
import {
  ABILITY_LABEL,
  collectStandIns,
  resolveSubstitution,
  type ActiveStandIn,
  type ResolvedAbility,
} from "./stand-ins.js";
import { acBonusType, isDodgeBonusType } from "./ac-bonus-types.js";
import { critThreatRange, isPiercingLightOrOneHandedWeapon } from "./crit-range.js";
import { dexWeaponFeatSources } from "./dex-weapon-feats.js";
import { chosenBonusClassSkills } from "./bonus-class-skills.js";
import { traitGrantedClassSkills } from "./traits.js";
import { featGrantedClassSkills } from "./feat-effects-resolve.js";
import { ARMOR_TRAINING_GRANT_UUID } from "./archetype-tier-replacements.js";
import { resolveClassFeatures } from "./archetypes.js";
import { collectSituationalNotes } from "./situational-notes.js";
import { withGrantedFeats } from "./granted-feats.js";
import { softstrikeUnarmedDie, weaponDamageMode } from "./nonlethal-attacks.js";
import { PIERCING_LIGHT_OR_ONE_HANDED_KEY } from "./grit-panache-spends.js";
import { computeRanger } from "./ranger.js";
import { orderByTag } from "./cavalier-orders.js";
import { collectModifiers, forTarget, type CollectedModifier } from "./collect.js";
import { computeDefenses } from "./defenses.js";
import { weaponDrBypasses } from "./dr-bypass.js";
import { computeKineticBlasts } from "./kinetic-blast.js";
import { KINETICIST_ELEMENTS } from "./kineticist-elements.js";
import { ORACLE_MYSTERIES } from "./oracle-mysteries.js";
import { resolveSave } from "./save-categories.js";
import { maneuverCategoryLabel, maneuverConditionalTotals } from "./maneuver-categories.js";
import { acConditionalTotals, type ScopedAcModifier } from "./ac-categories.js";
import { computeSenses } from "./senses.js";
import {
  carryAdjustments,
  computeEncumbrance,
  encumbranceLevelFor,
  encumberedSpeed,
  loadTierLabel,
} from "./encumbrance.js";
import { derivePcNaturalAttacks } from "./pc-natural-attacks/index.js";
import {
  attachPrecisionRiders,
  collectPrecisionSources,
  stackedSneakAttackDice,
} from "./precision-damage.js";
import {
  computePolymorphAttacks,
  polymorphFormOption,
  POLYMORPH_TIERS,
  type PolymorphTier,
} from "./polymorph.js";
import {
  deriveProficiencies,
  isArmorTypeProficient,
  isShieldTierProficient,
  isWeaponProficient,
  waivesImprovisedWeaponPenalty,
} from "./proficiency.js";
import { hasSlowAndSteady } from "./racial-traits.js";
import { abilityMod, buildRollData, totalLevel, type AbilityView } from "./rolldata.js";
import { resolveStack, synthetic, toComponents, type TypedModifier } from "./stacking.js";
import { normalizeWeaponGroup, WEAPON_TRAINING_BONUS_TYPE } from "./weapon-groups.js";
import {
  CHAINED_FLURRY_BAB_TIER,
  flurryClass,
  flurryMode,
  flurrySequence,
  isFlurryNaturalAttack,
  isFlurryWeapon,
  type FlurryWeapons,
} from "./flurry.js";
import { gunTrainingMatches } from "./gun-training.js";
import {
  babForLevels,
  FLY_SIZE_MOD,
  fractionalBab,
  fractionalSave,
  isTrainedOnly,
  PARAMETERIZED_SKILL_PREFIXES,
  ROGUE_FINESSE_TRAINING_LEVELS,
  saveForLevels,
  SIZE_AC_MOD,
  SKILL_ABILITY,
  SKILL_GROUPS,
  SKILL_IDS,
  skillBaseId,
  skillUsesAcp,
  specialSizeMod,
  STEALTH_SIZE_MOD,
} from "./tables.js";
import { classByTag, classFeatureByTag } from "./refdata-index.js";
import { classFeatureLevel, featureClasses } from "./class-feature-level.js";
import { witchPatronCastingBlock } from "./witch-patrons.js";

const SCHEMA_VERSION = 1;

/** Size categories smallest to largest, for stepping by a "size" change target. */
const SIZE_LADDER: readonly SizeId[] = [
  "fine",
  "dim",
  "tiny",
  "sm",
  "med",
  "lg",
  "huge",
  "grg",
  "col",
];

/** Shifts `size` by `steps` along {@link SIZE_LADDER}, clamped at either end. */
function shiftSize(size: SizeId, steps: number): SizeId {
  const idx = SIZE_LADDER.indexOf(size);
  const clamped = Math.min(SIZE_LADDER.length - 1, Math.max(0, idx + steps));
  return SIZE_LADDER[clamped]!;
}

/**
 * Weapon damage-die size progression (CRB p.145 weapon-size damage table,
 * reprinted from the designer FAQ on size changes: "Occasionally a
 * character's size will change... to determine the new damage, find the
 * die on the size chart and move it the appropriate number of size
 * categories"). Two independent chains, since the published chart isn't one
 * single sequence — a die's neighbors depend on which family it's in:
 *
 * - `SIZE_DIE_CHAIN_MAIN`: the common one-handed/light-weapon family
 *   (1 -> 1d2 -> 1d3 -> 1d4 -> 1d6 -> 1d8 -> 2d6 -> 3d6 -> 4d6 -> 6d6 -> 8d6
 *   -> 12d6 -> 16d6).
 * - `SIZE_DIE_CHAIN_D8`: the "big single-die" family starting at 1d10 (e.g.
 *   greatclub) — 1d10 -> 2d8 -> 3d8 -> 4d8 -> 6d8 -> 8d8 -> 12d8 -> 16d8.
 *
 * Kept exactly as published: a die the chart doesn't print (2d4, 1d12, 2d12)
 * is NOT inserted here, it's converted to its charted equivalent first — see
 * {@link normalizeToChain}.
 */
const SIZE_DIE_CHAIN_MAIN: readonly string[] = [
  "1",
  "1d2",
  "1d3",
  "1d4",
  "1d6",
  "1d8",
  "2d6",
  "3d6",
  "4d6",
  "6d6",
  "8d6",
  "12d6",
  "16d6",
];
const SIZE_DIE_CHAIN_D8: readonly string[] = [
  "1d10",
  "2d8",
  "3d8",
  "4d8",
  "6d8",
  "8d8",
  "12d8",
  "16d8",
];
const SIZE_DIE_INDEX: ReadonlyMap<string, { chain: readonly string[]; idx: number }> = new Map(
  [SIZE_DIE_CHAIN_MAIN, SIZE_DIE_CHAIN_D8].flatMap((chain) =>
    chain.map((die, idx) => [die, { chain, idx }] as const),
  ),
);

/**
 * Converts a die the size chart doesn't print onto the charted die it counts
 * as, per the FAQ's own escape hatch: "If the die type is not referenced on
 * this chart, apply the following rules before adjusting the damage dice. 2d4
 * counts as 1d8 on the chart, 3d4 counts as 2d6 on the chart, and so on for
 * higher numbers of d4. 1d12 counts as 2d6 on the chart, and so on for higher
 * numbers of d12."
 *
 * Both "and so on" runs advance one chart step per extra die, so this is index
 * arithmetic on {@link SIZE_DIE_CHAIN_MAIN} rather than a lookup table: `Nd4`
 * lands at index 3 + N (2d4 -> 1d8, 3d4 -> 2d6, ...) and `Nd12` at index 5 + N
 * (1d12 -> 2d6, 2d12 -> 3d6, ...). 1d4 is printed on the chart already and is
 * left alone.
 */
function normalizeToChain(dice: string): string {
  const m = /^(\d+)d(4|12)$/.exec(dice);
  if (!m) return dice;
  const count = Number(m[1]);
  const isD4 = m[2] === "4";
  if (count < (isD4 ? 2 : 1)) return dice;
  const idx = (isD4 ? 3 : 5) + count;
  return SIZE_DIE_CHAIN_MAIN[Math.min(idx, SIZE_DIE_CHAIN_MAIN.length - 1)]!;
}

/**
 * `SIZE_DIE_CHAIN_MAIN` and `SIZE_DIE_CHAIN_D8` interleave into ONE
 * underlying die-size progression once dice reach 1d8/1d10: `1d6`(4) and
 * `1d10`(6) both sit one row past `1d8`(5), and each chain then advances two
 * rows at a time (`1d8`->`2d6` skips over `1d10`; `1d10`->`2d8` skips over
 * `2d6`). This is exactly the FAQ's own "two steps" vs "one step" language
 * below: a plain {@link SIZE_DIE_CHAIN_MAIN}/`_D8` index step already equals
 * two FAQ steps once past 1d8, and one FAQ step below it. `combinedChartIndex`
 * and {@link dieAtCombinedChartIndex} convert to/from that single merged
 * numbering so {@link scaleWeaponDamageDice} can walk it in FAQ-step units.
 */
function combinedChartIndex(entry: { chain: readonly string[]; idx: number }): number {
  if (entry.chain === SIZE_DIE_CHAIN_D8) return entry.idx * 2 + 6;
  return entry.idx <= 5 ? entry.idx : entry.idx * 2 - 5;
}

/** Inverse of {@link combinedChartIndex}, clamped at either end of whichever chain the index resolves onto. */
function dieAtCombinedChartIndex(ci: number): string {
  if (ci <= 5) return SIZE_DIE_CHAIN_MAIN[Math.max(0, ci)]!;
  if (ci % 2 === 0) {
    return SIZE_DIE_CHAIN_D8[Math.min((ci - 6) / 2, SIZE_DIE_CHAIN_D8.length - 1)]!;
  }
  return SIZE_DIE_CHAIN_MAIN[Math.min((ci + 5) / 2, SIZE_DIE_CHAIN_MAIN.length - 1)]!;
}

/**
 * Shifts a weapon damage-dice display string (e.g. `"1d8"`) from `fromSize`
 * to `toSize` along the {@link SIZE_LADDER}, per the Paizo designer FAQ
 * "Size Changes, Effective Size Changes, and Damage Dice Progression"
 * (paizo.com/paizo/faq/v5748nruor1fm#v5748eaic9t3f, mirrored on aonprd.com):
 *
 * "When the damage dealt by a creature's weapons or natural attacks changes
 * due to a change in its size (or the size of its weapon), use the following
 * rules to determine the new damage. If the size increases by one step, look
 * up the original damage on the chart and increase the damage by two steps.
 * If the initial size is Small or lower (or is treated as Small or lower) or
 * the initial damage is 1d6 or less, instead increase the damage by one
 * step. If the size decreases by one step, look up the original damage on
 * the chart and decrease the damage by two steps. If the initial size is
 * Medium or lower (or is treated as Medium or lower) or the initial damage
 * is 1d8 or less, instead decrease the damage by one step."
 *
 * Each condition is re-checked at every single-category step against the
 * size/dice CURRENT at that step (not the original `fromSize`/`dice`), so a
 * multi-category shift (polymorph into a Fine form, say) walks the ladder one
 * category at a time rather than applying the FAQ's per-step rule once for
 * the whole distance — this is what makes a Medium longsword's well-known
 * printed progression (1d8 Medium, 1d6 Small, 1d4 Tiny, 1d3 Diminutive, 1d2
 * Fine; 2d6 Large, 3d6 Huge, 4d6 Gargantuan, 6d6 Colossal) fall out correctly:
 * every step below Large is size <= Small or is 1d6-and-below territory, so
 * it's a one-FAQ-step move each time, and Large-and-up normally isn't, so
 * it's two.
 *
 * Used when the wielder's effective size differs from the size the weapon's
 * `damageDice` was written for (Enlarge Person, Reduce Person, and active
 * polymorph forms all change effective size but not the stored per-weapon dice
 * string). Returns `dice` UNCHANGED when `fromSize === toSize` or when it
 * doesn't resolve onto a chain even after {@link normalizeToChain}.
 *
 * The conversion is one-way by design — a Medium greataxe counts as 2d6, so it
 * reads 3d6 at Large and 1d8 at Small, never 1d12 at either. That's not lossy
 * in practice because scaling always recomputes from the weapon's stored die,
 * so returning to base size prints 1d12 again.
 */
export function scaleWeaponDamageDice(dice: string, fromSize: SizeId, toSize: SizeId): string {
  if (fromSize === toSize) return dice;
  const entry = SIZE_DIE_INDEX.get(normalizeToChain(dice));
  if (!entry) return dice;
  const fromIdx = SIZE_LADDER.indexOf(fromSize);
  const toIdx = SIZE_LADDER.indexOf(toSize);
  const growing = toIdx > fromIdx;
  const smallOrLowerIdx = SIZE_LADDER.indexOf("sm");
  const mediumOrLowerIdx = SIZE_LADDER.indexOf("med");
  let ci = combinedChartIndex(entry);
  for (let cur = fromIdx; cur !== toIdx; cur += growing ? 1 : -1) {
    if (growing) {
      const exception = cur <= smallOrLowerIdx || ci <= 4; // "initial damage is 1d6 or less"
      ci += exception ? 1 : 2;
    } else {
      const exception = cur <= mediumOrLowerIdx || ci <= 5; // "initial damage is 1d8 or less"
      ci -= exception ? 1 : 2;
    }
    // Re-resolve against a real printed die before the next iteration so a
    // die already clamped at the top/bottom of its chain doesn't drift into
    // an unclamped index that would flip a later step's own exception check.
    ci = combinedChartIndex(SIZE_DIE_INDEX.get(dieAtCombinedChartIndex(ci))!);
  }
  return dieAtCombinedChartIndex(ci);
}

/**
 * Applies collected modifiers for one movement mode to `speeds[mode]` in
 * place. Foundry's `operator: "set"` changes (Slow, Debilitating Injury, ...)
 * replace the mode's value outright rather than adding to it; when more than
 * one "set" change targets the same mode at once, the LOWEST wins — every
 * "set" change in the vendored slice is a penalty, so "lowest" is "most
 * restrictive," which is the correct way for such effects to combine.
 * Additive changes apply on top of the base value whenever no "set" is
 * present: `base`-typed ones (barbarian fast movement, Travel domain) are
 * untyped increases to base speed and sum, the rest stack by bonus type, so
 * Haste's enhancement bonus doesn't add to a monk's enhancement bonus.
 */
function applySpeedTarget(
  speeds: Record<string, number>,
  collected: CollectedModifier[],
  mode: string,
  target: string,
): void {
  const mods = forTarget(collected, target);
  if (mods.length === 0) return;
  const setMods = mods.filter((m) => m.operator === "set");
  if (setMods.length > 0) {
    speeds[mode] = Math.min(...setMods.map((m) => m.value));
    return;
  }
  let addTotal = resolveStack(mods.filter((m) => m.type !== "base")).total;
  for (const m of mods) if (m.type === "base") addTotal += m.value;
  if (addTotal) speeds[mode] = (speeds[mode] ?? 0) + addTotal;
}

/**
 * Provenance label for an ability line that may have been substituted — plain
 * ability name normally, ability plus the granting feature when a substitution
 * won, so the sheet explains why AC is reading Intelligence.
 */
function abilityLabelFor(resolved: ResolvedAbility): string {
  const base = ABILITY_LABEL[resolved.ability];
  return resolved.substitution ? `${base} (${resolved.substitution.source})` : base;
}

/* ------------------------------------------------------------- temp HP */

/**
 * Aggregates every `tempHp`-targeting `Change` into `HitPoints.grantedTemp`.
 * NOT `resolveStack` (typed-bonus stacking is per bonus TYPE —
 * dodge/untyped/circumstance sum, others take the highest-within-type) —
 * temporary HP stacking is per SOURCE (Paizo FAQ / CRB p. 208 "Combining
 * Magical Effects": temp HP from the same source doesn't stack, temp HP from
 * different sources does), so this groups by each modifier's `source` (display
 * name — two active instances of the identical buff share the same `source`
 * string even though their `sourceId`s/instanceIds differ, which is exactly
 * "same source" in the FAQ's sense), takes the highest value within each
 * group, then SUMS across groups.
 */
function computeGrantedTempHp(collected: CollectedModifier[]): {
  total: number;
  components: ModifierComponent[];
} {
  const mods = forTarget(collected, "tempHp");
  if (mods.length === 0) return { total: 0, components: [] };
  const bySource = new Map<string, CollectedModifier[]>();
  for (const m of mods) {
    const arr = bySource.get(m.source);
    if (arr) arr.push(m);
    else bySource.set(m.source, [m]);
  }
  const components: ModifierComponent[] = [];
  let total = 0;
  for (const [, group] of bySource) {
    const best = group.reduce((a, b) => (b.value > a.value ? b : a));
    if (best.value > 0) total += best.value;
    for (const m of group) {
      components.push({
        source: m.source,
        sourceId: m.sourceId,
        type: m.type,
        value: m.value,
        applied: m === best && best.value > 0,
      });
    }
  }
  return { total, components };
}

/* ----------------------------------------------------------------- abilities */

function computeAbilities(
  doc: CharacterDoc,
  collected: CollectedModifier[],
): Record<AbilityId, AbilityView & { components: ModifierComponent[] }> {
  const result = {} as Record<AbilityId, AbilityView & { components: ModifierComponent[] }>;
  for (const id of ABILITY_IDS) {
    const base = doc.abilities[id] ?? 10;
    const stack = resolveStack(forTarget(collected, id));
    const total = base + stack.total;
    result[id] = {
      base,
      total,
      mod: abilityMod(total),
      components: [synthetic("Base", "base", base), ...toComponents(stack.modifiers)],
    };
  }
  return result;
}

/* -------------------------------------------------------------------- saves */

/**
 * `ability` is the save's ability term — normally the save's fixed ability
 * (Con/Dex/Wis for fort/ref/will), but Reflex's and Will's can be
 * substituted (see `stand-ins.ts`). Fortitude callers pass a
 * `ResolvedAbility` with no `substitution`, so the label is the plain ability.
 */
function computeSave(
  which: "fort" | "ref" | "will",
  classes: CharacterDoc["identity"]["classes"],
  refData: RefData,
  ability: ResolvedAbility,
  collected: CollectedModifier[],
  fractional: boolean,
): ResolvedStat {
  const tiers: { tier: SaveTier; level: number }[] = [];
  for (const c of classes) {
    const def = classByTag(refData, c.tag);
    if (def) tiers.push({ tier: def.saves[which], level: c.level });
  }
  // Fractional base bonuses (Pathfinder Unchained, opt-in per character):
  // sum the exact fractions and round down once, granting the good save's +2
  // once for the save rather than once per good-save class, the way a class
  // skill's +3 works. RAW rounds down per class and grants the +2 each time.
  const base = fractional
    ? fractionalSave(tiers)
    : tiers.reduce((sum, t) => sum + saveForLevels(t.tier, t.level), 0);
  const all = [...forTarget(collected, which), ...forTarget(collected, "allSavingThrows")];

  const { total, stack, conditionals } = resolveSave(which, base + ability.mod, all);
  const label = ability.substitution
    ? `Ability (${ability.ability}, ${ability.substitution.source})`
    : `Ability (${ability.ability})`;
  const components: ModifierComponent[] = [
    synthetic("Base", "base", base),
    synthetic(label, "ability", ability.mod),
    ...toComponents(stack.modifiers),
  ];
  return conditionals.length > 0 ? { total, components, conditionals } : { total, components };
}

/* ----------------------------------------------------------------------- AC */

type AcCategory = AcComponent["category"];

function categoryFor(target: string, type: string): AcCategory {
  if (target === "aac") return "armor";
  if (target === "sac") return "shield";
  if (target === "nac") return "natural";
  if (isDodgeBonusType(type)) return "dodge";
  if (type === "deflection") return "deflection";
  return "generic";
}

const TOUCH_CATEGORIES: ReadonlySet<AcCategory> = new Set<AcCategory>([
  "base",
  "dex",
  "size",
  "dodge",
  "deflection",
  "generic",
]);
const FLAT_FOOTED_CATEGORIES: ReadonlySet<AcCategory> = new Set<AcCategory>([
  "base",
  "armor",
  "shield",
  "natural",
  "size",
  "deflection",
  "generic",
]);

/**
 * RAW: CMD benefits from these eight *named* AC BONUS types (deflection,
 * dodge, circumstance, insight, luck, morale, profane, sacred) in addition to
 * BAB/Str/Dex/size. Armor, shield, and natural-armor bonuses never apply.
 * Untyped/enhancement/racial/etc. AC bonuses are likewise excluded — a
 * vendored source that wants an untyped bonus to also affect CMD (e.g. a
 * monk's Wis-to-AC class feature) carries its own explicit `cmd`-target
 * change for that (see the CMB/CMD block in {@link compute}).
 *
 * This exclusion is for BONUSES only — "any penalties to a creature's AC
 * also apply to its CMD" (CRB p.199) is unconditional, so an "ac" PENALTY
 * (negative value) auto-applies to CMD regardless of its type, named or not.
 */
const CMD_AC_TYPES: ReadonlySet<string> = new Set([
  "deflection",
  "dodge",
  // Haste's dodge bonus, typed apart only so two hastes don't stack.
  "haste",
  "circumstance",
  "insight",
  "luck",
  "morale",
  "profane",
  "sacred",
]);

/**
 * `acAbility` is the ability feeding AC's Dexterity line — normally Dex, but
 * an ability substitution (Student of War's Mind Over Metal) can replace it;
 * see `stand-ins.ts`.
 *
 * The armor/load max-Dex cap still binds the substituted modifier. Mind Over
 * Metal says so explicitly — the armor's normal maximum Dexterity bonus still
 * applies, limiting how much of the Intelligence bonus reaches AC — so the cap
 * is a property of the AC term rather than of the ability feeding it.
 */
function computeAc(
  doc: CharacterDoc,
  size: SizeId,
  acAbility: ResolvedAbility,
  collected: CollectedModifier[],
  encumbrance?: DerivedEncumbrance,
): ArmorClass {
  const dexMod = acAbility.mod;
  // Gather candidates as {category, type, value, source}, then stack within each
  // (category|type) group so e.g. armor base + armor enhancement stack but two
  // luck bonuses to AC do not.
  interface AcCand extends TypedModifier {
    category: AcCategory;
    /**
     * Set on a worn piece's enhancement bonus, naming the piece whose own
     * armor/shield bonus it enhances. A magic armor's "+1" enhances *that
     * armor's* bonus, so when the piece loses the armor-bonus competition
     * (bracers of armor beat it, say) its enhancement has nothing left to
     * enhance and drops out with it.
     */
    enhances?: string;
    /** Identity a worn piece's `enhances` back-reference points at. */
    pieceKey?: string;
  }
  const cands: AcCand[] = [];

  cands.push({
    category: "base",
    type: "base",
    value: 10,
    source: "Base",
    applied: true,
  } as AcCand);

  // worn armor / shield + max-dex cap
  let maxDexCap: number | undefined;
  let armorTotal = 0;
  let shieldTotal = 0;
  let wornIndex = 0;
  for (const inst of doc.build.gear ?? []) {
    if (!inst.equipped || !inst.armor) continue;
    const a = inst.armor;
    const label = inst.name ?? (a.slot === "shield" ? "Shield" : "Armor");
    // Per-piece, not per-label: two identically-named pieces must not have one's
    // enhancement follow the other's base bonus out of the breakdown.
    const pieceKey = `worn:${wornIndex++}`;
    const isShield = a.slot === "shield";
    const category: AcCategory = isShield ? "shield" : "armor";
    if (isShield) shieldTotal += a.ac;
    else armorTotal += a.ac;
    cands.push({
      // Worn armor's own AC IS the armor (or shield) bonus, so it competes with
      // every other source of one — mage armor, bracers, a second worn piece.
      category,
      type: acBonusType(isShield ? "sac" : "aac", "untyped"),
      value: a.ac,
      source: label,
      pieceKey,
    });
    if (a.enhancement) {
      cands.push({
        category,
        type: "enh",
        value: a.enhancement,
        source: `${label} (enhancement)`,
        enhances: pieceKey,
      });
    }
    // A tower shield's max-Dex cap binds the same as an armor's (RAW) — read
    // regardless of slot, and combined as the worst (lowest) of every
    // equipped piece that carries one.
    if (a.maxDex !== undefined) {
      maxDexCap = maxDexCap === undefined ? a.maxDex : Math.min(maxDexCap, a.maxDex);
    }
  }
  void armorTotal;
  void shieldTotal;

  // armor-training max-dex increase
  const mDexBonus = forTarget(collected, "mDexA").reduce((s, m) => s + m.value, 0);
  if (maxDexCap !== undefined) maxDexCap += mDexBonus;

  // Encumbrance (optional rule): a medium/heavy load imposes its own
  // max-Dex-to-AC cap, combining with any worn-armor cap as "whichever is more
  // restrictive wins" (PF1 RAW — the two never stack additively).
  const loadCap = encumbrance?.maxDexCap;
  const combinedDexCap =
    loadCap === undefined
      ? maxDexCap
      : maxDexCap === undefined
        ? loadCap
        : Math.min(maxDexCap, loadCap);
  const cappedDex = combinedDexCap === undefined ? dexMod : Math.min(dexMod, combinedDexCap);
  // Label the Dexterity line with the load tier only when the load's cap is
  // the one actually binding (equal-or-more restrictive than any armor cap) —
  // otherwise it reads exactly as it did before this feature existed.
  const dexBoundByLoad =
    loadCap !== undefined &&
    cappedDex < dexMod &&
    (maxDexCap === undefined || loadCap <= maxDexCap);
  // Qualifiers stack in one parenthetical: the granting feature when the
  // ability was substituted, and the load tier when the load's cap is the one
  // actually binding.
  const dexQualifiers = [
    ...(acAbility.substitution ? [acAbility.substitution.source] : []),
    ...(dexBoundByLoad ? [loadTierLabel(encumbrance!.tier)] : []),
  ];
  cands.push({
    category: "dex",
    type: "untyped",
    value: cappedDex,
    source:
      dexQualifiers.length > 0
        ? `${ABILITY_LABEL[acAbility.ability]} (${dexQualifiers.join(", ")})`
        : ABILITY_LABEL[acAbility.ability],
  });

  const sizeMod = SIZE_AC_MOD[size];
  if (sizeMod !== 0) cands.push({ category: "size", type: "size", value: sizeMod, source: "Size" });

  // typed AC changes from items/features: ac / aac / sac / nac. An
  // AC-category-scoped modifier (Change.acCategories — "+1 dodge bonus to AC
  // against traps") is held out of the headline candidates, same as a
  // save-category scope is held out of a save's headline total — it feeds
  // only the conditional lines built after the headline stacks resolve.
  // Only the bare "ac" target honors the scope (see Change.acCategories).
  const acScoped: ScopedAcModifier[] = [];
  for (const target of ["ac", "aac", "sac", "nac"]) {
    for (const m of forTarget(collected, target)) {
      const type = acBonusType(target, m.type);
      const category = categoryFor(target, m.type);
      if (target === "ac" && (m.acCategories?.length ?? 0) > 0) {
        acScoped.push({ ...m, type, stackCategory: category });
        continue;
      }
      cands.push({ ...m, type, category });
    }
  }

  // stack within (category|type)
  const groups = new Map<string, AcCand[]>();
  for (const c of cands) {
    const key = `${c.category}|${c.type}`;
    const arr = groups.get(key);
    if (arr) arr.push(c);
    else groups.set(key, [c]);
  }

  const components: AcComponent[] = [];
  /** Worn pieces whose own armor/shield bonus survived the competition. */
  const winningPieces = new Set<string>();
  const enhancements: { component: AcComponent; enhances: string }[] = [];
  for (const [, group] of groups) {
    const stack = resolveStack(group);
    stack.modifiers.forEach((m, i) => {
      const cand = group[i]!;
      const component: AcComponent = {
        source: m.source,
        sourceId: m.sourceId,
        type: m.type,
        value: m.value,
        applied: m.applied,
        category: cand.category,
      };
      if (m.applied && cand.pieceKey !== undefined) winningPieces.add(cand.pieceKey);
      if (cand.enhances !== undefined) enhancements.push({ component, enhances: cand.enhances });
      components.push(component);
    });
  }
  // An enhancement bonus only ever enhanced its own piece's armor/shield bonus,
  // so it goes when that bonus does (a +1 chain shirt under bracers of armor +8
  // contributes 8, not 9).
  for (const { component, enhances } of enhancements) {
    if (!winningPieces.has(enhances)) component.applied = false;
  }

  const sumWhere = (pred: (c: AcComponent) => boolean) =>
    components.reduce((s, c) => (c.applied && pred(c) ? s + c.value : s), 0);

  // Flat-footed loses the Dex (and dodge) bonus to AC, but a Dex/dodge
  // PENALTY still applies — flat-footed AC can never exceed normal AC. So a
  // component outside FLAT_FOOTED_CATEGORIES still counts when it's negative.
  const flatFooted = components.reduce(
    (s, c) =>
      c.applied && (FLAT_FOOTED_CATEGORIES.has(c.category) || c.value < 0) ? s + c.value : s,
    0,
  );

  const normal = sumWhere(() => true);
  const touch = sumWhere((c) => TOUCH_CATEGORIES.has(c.category));
  // Each scoped category hangs its line off normal or touch AC (see
  // `AcCategory.against`); flat-footed takes none.
  const scopedCands = cands.map((c) => ({ ...c, stackCategory: c.category }));
  const conditionals = acConditionalTotals("normal", normal, scopedCands, acScoped);
  const touchConditionals = acConditionalTotals(
    "touch",
    touch,
    scopedCands.filter((c) => TOUCH_CATEGORIES.has(c.category)),
    acScoped,
  );

  return {
    normal,
    touch,
    flatFooted,
    components,
    ...(conditionals.length > 0 ? { conditionals } : {}),
    ...(touchConditionals.length > 0 ? { touchConditionals } : {}),
  };
}

/* ------------------------------------------------------- armor speed / ASF */

/**
 * Highest armor `type` (weight class: 0 none/1 light/2 med/3 heavy) among
 * equipped BODY armor — shields don't impose the "Table: Speed" reduction.
 * `WornArmor.type` already reflects any material-driven shift (mithral
 * lightens by one step, see `model/materials.ts`), so this automatically picks
 * up e.g. mithral full plate reading as medium.
 */
function heaviestWornArmorType(doc: CharacterDoc): number {
  let max = 0;
  for (const inst of doc.build.gear ?? []) {
    if (inst.equipped && inst.armor?.slot === "armor" && inst.armor.type) {
      max = Math.max(max, inst.armor.type);
    }
  }
  return max;
}

/**
 * Effective armor check penalty for a single worn armor/shield piece (CRB,
 * Equipment: masterwork armor/shields have their check penalty lessened by
 * 1, to a minimum of 0; magic armor with an enhancement bonus of +1 or
 * higher is automatically masterwork and gets that same single -1, not an
 * additional one). `WornArmor.acp` holds the listed/base penalty — the raw
 * table value after any special-material adjustment baked in at pick time
 * (`apps/web/src/model/doc.ts` `addWornArmorFromRef`), but before this
 * masterwork/enhancement reduction, so it applies uniformly whether the
 * armor came from `RefData` or was entered by hand.
 *
 * Mithral and darkwood items are always masterwork (CRB p. 154), so they
 * take this -1 on top of their own pick-time reduction (mithral -3, a
 * darkwood shield -2; see `apps/web/src/model/materials.ts`).
 */
export function armorPieceAcp(
  armor: Pick<WornArmor, "acp" | "masterwork" | "enhancement" | "material">,
): number {
  const raw = armor.acp ?? 0;
  if (raw >= 0) return 0;
  const masterworked =
    armor.masterwork === true ||
    (armor.enhancement ?? 0) >= 1 ||
    armor.material === "mithral" ||
    armor.material === "darkwood";
  return masterworked ? Math.min(0, raw + 1) : raw;
}

/**
 * Class tags recognised as arcane spellcasters for arcane-spell-failure (ASF)
 * display — clean-room from PF1 RAW, not derived from Foundry data (the
 * vendored `ClassRef` carries no arcane/divine flag). This is the arcane
 * subset of `tables.ts`'s `SpellProgression` tags: wizard, sorcerer, arcanist
 * (ACG), and magus (UM) are int/cha-based arcane casters (arcanist has no
 * armor proficiency at all — "not proficient with any type of armor or shield"
 * per its own Weapon and Armor Proficiency feature — while magus gets a
 * level-gated exemption, see `ARMOR_EXEMPTIONS`); bard is a spontaneous arcane
 * caster, witch (APG) is a full prepared-arcane caster, and bloodrager (ACG)
 * is a spontaneous arcane caster too (own spell list, cha-based);
 * cleric/druid/paladin/ranger/shaman/warpriest/hunter are divine and never
 * incur ASF at all. Summoner and skald (both Cha-based spontaneous casters)
 * are also arcane — inquisitor (Wis-based) is divine and stays out of this
 * set.
 */
const ARCANE_CASTER_TAGS: ReadonlySet<string> = new Set([
  "wizard",
  "sorcerer",
  "arcanist",
  "magus",
  "bard",
  "summoner",
  "skald",
  "witch",
  "bloodrager",
  // Summoner (Unchained) is the same Cha-based arcane spontaneous caster as
  // the base summoner (see `CASTER_MODELS.summonerUnchained`'s doc comment).
  "summonerUnchained",
  "prophetOfKalistrade",
  "redMantisAssassin",
]);

/**
 * One class's PF1-RAW "Weapon and Armor Proficiency" arcane-spell-failure
 * exemption — clean-room from each class's own Archives of Nethys page
 * (legacy.aonprd.com), not Foundry source:
 *
 * - Bard (CRB): "...cast bard spells while wearing light armor and using a
 *   shield without incurring the normal arcane spell failure chance." —
 *   light armor AND a shield, no ASF.
 * - Summoner (APG) / Summoner Unchained: "...cast summoner spells while
 *   wearing light armor without incurring the normal arcane spell failure
 *   chance... wearing medium or heavy armor, or using a shield, incurs a
 *   chance of arcane spell failure..." — light armor ONLY, a shield still
 *   incurs ASF. (Unchained restates identical wording, not a different rule.)
 * - Skald (ACG): "...cast skald spells while wearing light or medium armor
 *   and even while using a shield without incurring the normal arcane spell
 *   failure chance." — light OR medium armor, even with a shield (tower
 *   shields aren't a skald proficiency, but the schema doesn't distinguish
 *   shield sub-types, so any equipped shield is treated as covered).
 * - Bloodrager (ACG): "...cast bloodrager spells while wearing light armor
 *   or medium armor without incurring the normal arcane spell failure
 *   chance... wearing heavy armor or wielding a shield incurs a chance of
 *   arcane spell failure..." — light OR medium armor, a shield still incurs
 *   ASF.
 * - Magus (UM): light armor at 1st ("Weapon and Armor Proficiency"), medium
 *   armor added at 7th ("Medium Armor" class feature), heavy armor added at
 *   13th ("Heavy Armor" class feature); "a magus wearing [medium/heavy]
 *   armor or using a shield incurs a chance of arcane spell failure" — a
 *   shield always incurs ASF regardless of level.
 * - Red Mantis Assassin: "...can cast Red Mantis assassin spells while
 *   wearing light armor without incurring the normal arcane spell failure."
 *   Light armor only; the class has no shield proficiency.
 *
 * `maxArmorType` mirrors `heaviestWornArmorType`'s weight scale (0 none/1
 * light/2 medium/3 heavy) and is a function of the class's own level so the
 * magus's exemption widens as she levels.
 */
interface ArcaneArmorExemption {
  /** Display label for the sheet's exemption footnote. */
  label: string;
  /** Heaviest armor type (0-3) exempted from ASF, given this class's level. */
  maxArmorType: (classLevel: number) => number;
  /** Whether the exemption still holds when a shield is equipped. */
  shieldOk: boolean;
}

const ARMOR_EXEMPTIONS: Readonly<Record<string, ArcaneArmorExemption>> = {
  bard: { label: "Bard", maxArmorType: () => 1, shieldOk: true },
  summoner: { label: "Summoner", maxArmorType: () => 1, shieldOk: false },
  summonerUnchained: {
    label: "Summoner (Unchained)",
    maxArmorType: () => 1,
    shieldOk: false,
  },
  skald: { label: "Skald", maxArmorType: () => 2, shieldOk: true },
  bloodrager: { label: "Bloodrager", maxArmorType: () => 2, shieldOk: false },
  magus: {
    label: "Magus",
    maxArmorType: (classLevel) => (classLevel >= 13 ? 3 : classLevel >= 7 ? 2 : 1),
    shieldOk: false,
  },
  redMantisAssassin: { label: "Red Mantis Assassin", maxArmorType: () => 1, shieldOk: false },
};

/** "light armor" / "light or medium armor" / "light, medium, or heavy armor". */
function armorTierLabel(maxArmorType: number): string {
  if (maxArmorType >= 3) return "light, medium, or heavy armor";
  if (maxArmorType >= 2) return "light or medium armor";
  return "light armor";
}

/**
 * Total arcane spell failure chance (%) from equipped armor + shields, only
 * for characters with at least one arcane-casting class — divine- only
 * characters get `undefined` back (ASF doesn't apply to them at all).
 *
 * Armor-proficiency exemption (PF1 RAW, see `ARMOR_EXEMPTIONS`): several
 * arcane classes ignore ASF while wearing armor within their own proficiency
 * (and, for bard/skald, even with a shield). This is applied here only when
 * the exempt class is the character's ONLY arcane class — a multiclass
 * wizard/bard still incurs ASF for her wizard spells regardless of what she's
 * wearing, so `total` stays the plain (conservative) sum in that case. This
 * app models ASF as a single sheet-level number rather than
 * per-spell/per-class, so the exemption is necessarily all-or-nothing: where a
 * multiclass character's arcane classes disagree on armor proficiency (e.g.
 * wizard + skald), the exemption is withheld entirely and the sheet shows the
 * conservative (higher) total rather than guessing which spell the player is
 * about to cast.
 */
function computeArcaneSpellFailure(
  doc: CharacterDoc,
): { total: number; exempt: boolean; exemptNote?: string } | undefined {
  const classes = doc.identity.classes.filter((c) => c.level > 0);
  const classTags = new Set(classes.map((c) => c.tag));
  const arcaneTags = [...classTags].filter((t) => ARCANE_CASTER_TAGS.has(t));
  if (arcaneTags.length === 0) return undefined;

  let rawTotal = 0;
  let hasShield = false;
  for (const inst of doc.build.gear ?? []) {
    if (!inst.equipped || !inst.armor) continue;
    rawTotal += inst.armor.asf ?? 0;
    if (inst.armor.slot === "shield") hasShield = true;
  }

  const soleArcaneTag = arcaneTags.length === 1 ? arcaneTags[0] : undefined;
  const rule = soleArcaneTag ? ARMOR_EXEMPTIONS[soleArcaneTag] : undefined;
  let exempt = false;
  let exemptNote: string | undefined;
  if (rule && soleArcaneTag) {
    const classLevel = classFeatureLevel(doc, soleArcaneTag);
    const maxArmorType = rule.maxArmorType(classLevel);
    exempt = (rule.shieldOk || !hasShield) && heaviestWornArmorType(doc) <= maxArmorType;
    if (exempt) {
      exemptNote = `${rule.label}: exempt in ${armorTierLabel(maxArmorType)}${
        rule.shieldOk ? " (shield included)" : ", no shield"
      }`;
    }
  }
  return { total: exempt ? 0 : rawTotal, exempt, exemptNote };
}

/* ----------------------------------------------------------------------- HP */

/** Allowlisted stat-override keys the engine recognises. */
const STAT_OVERRIDE_KEYS = new Set([
  "hp.max",
  "ac.normal",
  "speeds.land",
  "initiative.total",
  "bab",
  "cmd",
  "cmb",
  "saves.fort.total",
  "saves.ref.total",
  "saves.will.total",
]);

function computeHp(
  doc: CharacterDoc,
  refData: RefData,
  conMod: number,
  collected: CollectedModifier[],
): HitPoints {
  const mode = doc.build.settings?.hpMode ?? "average";
  const hpRolls = doc.build.hpRolls ?? [];

  // Expand class levels in document order; the first overall level is maxed.
  // PF1 enforces a minimum of 1 HP per Hit Die after Con, so each level's
  // contribution is floored at 1 individually — a large negative Con penalty
  // can't drag a level (or the whole total) below its per-HD minimum.
  let hdBase = 0; // raw HP contribution from Hit Dice, pre-Con (display only)
  let hpFromLevels = 0; // actual HP from levels, post-Con, each level floored at 1
  let isFirstLevel = true;
  let hd = 0;
  for (const cls of doc.identity.classes) {
    const def = classByTag(refData, cls.tag);
    const die = def?.hd ?? 8;
    for (let i = 0; i < cls.level; i++) {
      let levelHp: number;
      if (isFirstLevel) {
        levelHp = die; // L1 always maxed regardless of mode
      } else if (mode === "max") {
        levelHp = die;
      } else if (mode === "rolled") {
        // hpRolls is indexed by character level (0-based = charLevel-1).
        const charLevel = hd + 1; // hd not yet incremented
        const rolled = hpRolls[charLevel - 1];
        levelHp = rolled != null && rolled > 0 ? rolled : Math.floor(die / 2) + 1;
      } else {
        // average
        levelHp = Math.floor(die / 2) + 1;
      }
      hdBase += levelHp;
      hpFromLevels += Math.max(1, levelHp + conMod);
      isFirstLevel = false;
      hd++;
    }
  }

  // Con modifier per Hit Die, as actually applied (reflects the per-HD floor
  // above, so this can differ from the naive `conMod * hd` when it binds).
  const conTotal = hpFromLevels - hdBase;

  // Favored-class HP choices (explicit only). "hp" and "both" each contribute +1.
  const fcbHp = (doc.build.favoredClassBonus ?? []).filter(
    (c) => c === "hp" || c === "both",
  ).length;

  // HP bonuses from collected modifiers (e.g. Toughness feat, class features).
  const hpStack = resolveStack(forTarget(collected, "hp"));

  const auto = hdBase + conTotal + fcbHp + hpStack.total;

  const components: ModifierComponent[] = [];
  if (hdBase !== 0) components.push(synthetic("Hit Dice", "base", hdBase));
  if (conTotal !== 0)
    components.push(
      synthetic(`Con (${conMod >= 0 ? "+" : ""}${conMod} × ${hd} HD)`, "ability", conTotal),
    );
  if (fcbHp !== 0) components.push(synthetic("Favored class", "untyped", fcbHp));
  components.push(...toComponents(hpStack.modifiers));

  // Legacy override (backward compat, honoured in average/unset mode)
  const override = doc.build.maxHpOverride;
  const hasLegacyOverride = override != null && override > 0 && mode === "average";
  const max = hasLegacyOverride ? override : auto;

  return {
    auto,
    max,
    current: doc.live.hp.current,
    temp: doc.live.hp.temp,
    nonlethal: doc.live.hp.nonlethal,
    components,
    grantedTemp: computeGrantedTempHp(collected),
  };
}

/* ------------------------------------------------------------------- skills */

function computeSkills(
  doc: CharacterDoc,
  refData: RefData,
  abilityMods: Readonly<Record<AbilityId, number>>,
  standIns: readonly ActiveStandIn[],
  size: SizeId,
  collected: CollectedModifier[],
  encumbrance?: DerivedEncumbrance,
): Record<string, DerivedSkill> {
  // Class-skill set: union of all the character's classes' classSkills, plus
  // any class skills granted unconditionally by the race (e.g. Adaro always
  // treat Swim as a class skill). Both vendored lists carry the bare
  // "crf"/"pro"/"prf" id (never a per-instance one), so membership for a
  // parameterized instance is resolved via its base id below (see
  // skillBaseId).
  const classSkillSet = new Set<string>();
  for (const cls of doc.identity.classes) {
    const def = classByTag(refData, cls.tag);
    for (const s of def?.classSkills ?? []) classSkillSet.add(s);
  }
  const race = refData.races[doc.identity.race];
  for (const s of race?.classSkills ?? []) classSkillSet.add(s);
  // Player-chosen bonus class skills (e.g. Student of War's Additional
  // Skill), already truncated to the character's current entitlement.
  for (const s of chosenBonusClassSkills(doc, refData)) classSkillSet.add(s);
  // Fixed class skills granted by a feat's own text ("Knowledge (nobility) is
  // always a class skill for you" — Noble Scion, Street Smarts, ...).
  for (const s of featGrantedClassSkills(doc, refData.feats)) classSkillSet.add(s);
  // Fixed class skills granted by a picked trait's own text ("Sense Motive
  // is always a class skill for you" — Suspicious, and the vendored-catalog
  // entries promoted in trait-effects-extracted.ts).
  for (const s of traitGrantedClassSkills(doc, refData)) classSkillSet.add(s);

  // Element/order/mystery-granted bonus class skills: fixed by the choice
  // itself (which mystery/order/element), not a separate player pick, so
  // each is wired directly here rather than through `chosenBonusClassSkills`'
  // budgeted-pick pathway. Gated on the granting class's level, same "never
  // apply to a stale field on the wrong class" posture as every other
  // build-choice loop in `collect.ts` (see the cookbook's oracle-curse
  // example).
  const oracleLevel = classFeatureLevel(doc, "oracle");
  if (oracleLevel > 0 && doc.build.oracleMystery) {
    for (const s of ORACLE_MYSTERIES[doc.build.oracleMystery]?.classSkills ?? []) {
      classSkillSet.add(s);
    }
  }
  const orderGrantingLevel = classFeatureLevel(doc, "cavalier") + classFeatureLevel(doc, "samurai");
  if (orderGrantingLevel > 0 && doc.build.cavalierOrder) {
    for (const s of orderByTag(doc.build.cavalierOrder)?.orderSkills ?? []) classSkillSet.add(s);
  }
  const kineticistLevel = classFeatureLevel(doc, "kineticist");
  if (kineticistLevel > 0) {
    const elementTags = [
      doc.build.kineticistElement,
      ...(doc.build.kineticistExpandedElements ?? []),
    ];
    for (const tag of elementTags) {
      if (!tag) continue;
      for (const s of KINETICIST_ELEMENTS[tag]?.classSkills ?? []) classSkillSet.add(s);
    }
  }

  // Effective armor check penalty (negative). `acpA` reductions (armor
  // training, CRB p. 55) lessen the body armor's penalty, never below 0, and
  // leave a shield's alone.
  const acpReduction = forTarget(collected, "acpA").reduce((s, m) => s + Math.abs(m.value), 0);
  const wornAcp = (doc.build.gear ?? []).reduce((s, inst) => {
    if (!inst.equipped || !inst.armor) return s;
    const acp = armorPieceAcp(inst.armor);
    return s + (inst.armor.slot === "armor" ? Math.min(0, acp + acpReduction) : acp);
  }, 0);
  // Encumbrance (optional rule): a medium/heavy load imposes its own flat
  // armor check penalty. RAW (CRB p.171, Carrying Capacity): when wearing
  // armor, use the WORSE of armor ACP or load ACP for each category — the two
  // never stack additively. Mirrors the max-Dex worse-of just below.
  const loadAcp = encumbrance?.acp ?? 0;
  const effectiveAcp = Math.min(0, wornAcp, loadAcp);

  // Every skill.* modifier target, split into its "skill." suffix. Resolved
  // against the final id set below (a raw target with a dot, e.g.
  // "skill.crf.alchemy", already names one specific parameterized instance
  // regardless of whether that instance exists elsewhere on the doc).
  const skillTargets: { rest: string; m: TypedModifier }[] = [];
  for (const m of collected) {
    if (m.target.startsWith("skill.")) {
      skillTargets.push({ rest: m.target.slice("skill.".length), m });
    }
  }

  // Base id set: every static skill id, every ranked instance (including
  // parameterized ones like "crf.alchemy" from build.skillRanks), and any
  // parameterized instance named explicitly by a modifier target even if it
  // has no ranks yet.
  const idsSoFar = new Set<string>([
    ...SKILL_IDS,
    ...Object.keys(doc.build.skillRanks ?? {}),
    ...skillTargets.filter((t) => t.rest.includes(".")).map((t) => t.rest),
  ]);

  // Pre-group skill.* modifiers by base skill id (subskills route to the
  // parent). Three kinds of "rest": (1) a dotted rest names one specific
  // parameterized instance ("crf.alchemy") — targets only that id; (2) a
  // static compound-skill group alias (e.g. "knowledge" for Bardic
  // Knowledge) — fans out to its fixed member list (SKILL_GROUPS); (3) one
  // of the parameterized prefixes (crf/pro/prf) — fans out to the bare id
  // PLUS every "<prefix>.*" instance the character actually has (data-
  // dependent, so resolved against idsSoFar rather than a static table).
  const miscBySkill = new Map<string, TypedModifier[]>();
  for (const { rest, m } of skillTargets) {
    const targetIds: readonly string[] = rest.includes(".")
      ? [rest]
      : (SKILL_GROUPS[rest] ??
        (PARAMETERIZED_SKILL_PREFIXES.has(rest)
          ? [rest, ...[...idsSoFar].filter((id) => id.startsWith(`${rest}.`))]
          : [rest]));
    for (const id of targetIds) {
      const arr = miscBySkill.get(id);
      if (arr) arr.push(m);
      else miscBySkill.set(id, [m]);
    }
  }

  // Global skill-check modifiers (`skills` target, e.g. shaken/sickened) apply
  // to every skill in addition to any per-skill modifiers; `<ability>Skills`
  // (Divine Power's `strSkills`) to every skill keyed to that ability.
  const globalSkillMods = forTarget(collected, "skills");
  const abilitySkillMods = new Map(
    ABILITY_IDS.map((ab) => [ab, forTarget(collected, `${ab}Skills`)] as const),
  );

  const ids = new Set<string>([...idsSoFar, ...miscBySkill.keys()]);

  const skills: Record<string, DerivedSkill> = {};
  for (const id of ids) {
    const baseId = skillBaseId(id);
    const resolvedAbility = resolveSubstitution(
      `skill.${id}`,
      SKILL_ABILITY[baseId] ?? "int",
      abilityMods,
      standIns,
    );
    const { ability, mod: abilityModifier } = resolvedAbility;
    const ranks = doc.build.skillRanks?.[id] ?? 0;
    const classSkill = classSkillSet.has(id) || classSkillSet.has(baseId);
    const classSkillBonus = classSkill && ranks >= 1 ? 3 : 0;
    const usesAcp = skillUsesAcp(id);
    const acp = usesAcp ? effectiveAcp : 0;
    const stack = resolveStack([
      ...(miscBySkill.get(id) ?? []),
      ...globalSkillMods,
      ...abilitySkillMods.get(ability)!,
    ]);
    // Size modifies Stealth and Fly (CRB pp. 97, 106): a halfling's +4 Stealth
    // comes from being Small, not a racial trait, as does Enlarge's -4.
    const sizeMod = id === "ste" ? STEALTH_SIZE_MOD[size] : id === "fly" ? FLY_SIZE_MOD[size] : 0;
    const total = ranks + abilityModifier + classSkillBonus + acp + sizeMod + stack.total;
    const trainedOnly = isTrainedOnly(id);
    const usable = ranks > 0 || !trainedOnly;
    // Load-tier ACP is already folded into `acp` above; this is a display-only
    // provenance chip alongside the misc-modifier breakdown, not a second
    // addend into `total`.
    const loadAcpComponent: ModifierComponent[] =
      usesAcp && loadAcp !== 0 && encumbrance
        ? [synthetic(loadTierLabel(encumbrance.tier), "penalty", loadAcp)]
        : [];
    skills[id] = {
      id,
      ability,
      ...(resolvedAbility.substitution
        ? { abilitySource: resolvedAbility.substitution.source }
        : {}),
      ranks,
      abilityMod: abilityModifier,
      classSkillBonus,
      acp,
      miscMod: stack.total + sizeMod,
      total,
      classSkill,
      components: [
        ...loadAcpComponent,
        ...(sizeMod !== 0 ? [synthetic("Size", "size", sizeMod)] : []),
        ...toComponents(stack.modifiers),
      ],
      trainedOnly,
      usable,
    };
  }

  // Skill-for-skill stand-ins (Versatile Performance) use the other skill's
  // whole total, read before any stand-in rewrote it so two can't chain. The
  // character CAN substitute, so the higher total shows.
  const ownTotals = new Map(Object.values(skills).map((s) => [s.id, s.total]));
  for (const s of standIns) {
    if (s.kind !== "skill") continue;
    const target = skills[s.skill];
    const from = skills[s.from];
    if (!target || !from?.usable) continue;
    const replacing = ownTotals.get(s.from)!;
    if (replacing <= target.total) continue;
    skills[s.skill] = {
      ...target,
      total: replacing,
      usable: true,
      standIn: { skill: s.from, source: s.source, ownTotal: ownTotals.get(s.skill)! },
    };
  }
  return skills;
}

/* ------------------------------------------------------------ iteratives */

/**
 * Full-attack iterative sequence (PF1 CRB): an extra attack at BAB +6, +11,
 * and +16, each at a cumulative -5, capped at 4 attacks total.
 *
 * Returns `undefined` for a single attack (BAB < 6) so callers can omit the
 * field entirely rather than storing a length-1 array.
 *
 * Display-only and intentionally narrow: this does NOT account for
 * haste/speed extra attacks, two-weapon fighting, or flurry of blows — those
 * modify the iterative sequence beyond plain BAB and are out of scope here.
 */
export function iterativeSequence(bab: number, attackTotal: number): number[] | undefined {
  if (bab < 6) return undefined;
  const count = Math.min(4, 1 + Math.floor((bab - 1) / 5));
  return Array.from({ length: count }, (_, k) => attackTotal - 5 * k);
}

/* --------------------------------------------------------------- weapons */

/**
 * Every `<group>` key a weapon's `attack.weapon.<group>` /
 * `damage.weapon.<group>` bonuses should be gathered from: the weapon's
 * free-text, player-set `.group` tag (Weapon Focus/Specialization's
 * exact-match mechanism, unchanged — kept unnormalized for backward
 * compatibility with every `Change` already authored against it) UNIONED with
 * its vendored `.weaponGroups` semantic tags (Weapon Training and its
 * archetype reflavors), each normalized via `normalizeWeaponGroup` so an
 * authored target like `attack.weapon.blades-heavy` matches the vendored
 * `"bladesHeavy"` tag. Deduplicated so a weapon whose free-text tag happens to
 * coincide with one of its own semantic groups doesn't query the same target
 * twice (which would still resolve to the same single set of matching changes
 * either way — `forTarget` is not additive per call — but dedup keeps the
 * intent obvious). Hand-entered custom weapons have no `.weaponGroups` and
 * keep matching via `.group` alone.
 */
function weaponGroupKeys(w: Pick<WeaponInstance, "group" | "weaponGroups">): string[] {
  const keys = new Set<string>();
  if (w.group) keys.add(w.group);
  for (const g of w.weaponGroups ?? []) keys.add(normalizeWeaponGroup(g));
  return [...keys];
}

/**
 * The `<stat>.weapon.<group>` modifiers reaching a weapon through any of its
 * group keys. One source reaching it through two groups (Polearm Master's
 * spears-and-polearms bonus on a Tiger Fork) applies once, through the group
 * that gives it most. Weapon training bonuses share
 * `WEAPON_TRAINING_BONUS_TYPE`, so stacking keeps only the highest; when one
 * applies, an item's raise to the weapon training bonus (Gloves of
 * Dueling's `weaponTraining` change) joins once.
 */
function weaponGroupModifiers(
  collected: CollectedModifier[],
  stat: "attack" | "damage" | "cmb" | "cmd",
  keys: readonly string[],
): CollectedModifier[] {
  const bestBySource = new Map<string, { total: number; mods: CollectedModifier[] }>();
  for (const key of keys) {
    const bySource = new Map<string, CollectedModifier[]>();
    for (const m of forTarget(collected, `${stat}.weapon.${key}`)) {
      const source = m.sourceId ?? m.source;
      const list = bySource.get(source);
      if (list) list.push(m);
      else bySource.set(source, [m]);
    }
    for (const [source, mods] of bySource) {
      const total = mods.reduce((sum, m) => sum + m.value, 0);
      const best = bestBySource.get(source);
      if (!best || total > best.total) bestBySource.set(source, { total, mods });
    }
  }
  const mods = [...bestBySource.values()].flatMap((b) => b.mods);
  const trained = mods.some((m) => m.type === WEAPON_TRAINING_BONUS_TYPE && m.value > 0);
  return trained ? [...mods, ...forTarget(collected, "weaponTraining")] : mods;
}

/**
 * The Strength modifier a ranged weapon adds to damage (CRB p. 144): all of
 * it for a thrown weapon or a sling (which upstream groups with thrown
 * weapons), up to the Strength rating for a composite bow, only a penalty
 * for any other bow, and nothing for crossbows, firearms and the rest.
 * `undefined` means the weapon takes no Strength at all.
 */
function rangedStrengthDamage(
  w: WeaponInstance,
  groupKeys: readonly string[],
  strMod: number,
): number | undefined {
  if (groupKeys.includes("thrown")) return strMod;
  if (w.strRating !== undefined) return Math.min(strMod, w.strRating);
  if (groupKeys.includes("bows")) return Math.min(strMod, 0);
  return undefined;
}

/**
 * Rogue (Unchained) Finesse Training: true when `w` is eligible for the
 * character's Dex-to-damage substitution — one of `build.
 * rogueFinesseWeapons`' picks that have actually been UNLOCKED by the
 * character's current `rogueUnchained` class level
 * (`ROGUE_FINESSE_TRAINING_LEVELS` — 3rd/11th/19th) matches this weapon.
 * Matching is a free-text, case-insensitive substring check against the
 * weapon's display `name` (so a "rapier" pick matches a `WeaponInstance` named
 * "Rapier +1") OR an exact match against its free-text `group` tag — the same
 * convention Weapon Focus/Specialization already use via
 * `WeaponInstance.group` (not the semantic `WEAPON_GROUPS` vocabulary — RAW
 * scopes this ability to one weapon TYPE, not a whole group). Never blocks
 * selection; a character with no `rogueUnchained` levels or no picks simply
 * never matches.
 */
function rogueFinesseTrainingMatches(doc: CharacterDoc, w: WeaponInstance): boolean {
  const rogueLevel = classFeatureLevel(doc, "rogueUnchained");
  if (rogueLevel <= 0) return false;
  const unlockedTiers = ROGUE_FINESSE_TRAINING_LEVELS.filter((lvl) => rogueLevel >= lvl).length;
  const picks = (doc.build.rogueFinesseWeapons ?? []).slice(0, unlockedTiers);
  if (picks.length === 0) return false;
  const wname = w.name.trim().toLowerCase();
  const wgroup = (w.group ?? "").trim().toLowerCase();
  return picks.some((p) => {
    const needle = p?.trim().toLowerCase();
    if (!needle) return false;
    return wname.includes(needle) || wgroup === needle;
  });
}

/**
 * Non-proficient-ARMOR attack penalty (PF1 CRB "Armor Proficiency"): a
 * character wearing armor or wielding a shield outside their proficiency
 * suffers that piece's armor check penalty on ATTACK rolls too, in addition to
 * the Str/Dex skill checks it already always applies to (unconditionally,
 * proficient or not — see `computeSkills`'s `wornAcp`; this is deliberately
 * NOT threaded through there, to avoid double-applying). One component per
 * non-proficient equipped piece, so multiple non-proficient items (a
 * non-proficient suit AND a non-proficient shield) stack, matching how their
 * ACP already stacks going into `wornAcp`.
 *
 * Mithral's one-category lightening doesn't apply to proficiency (CRB p.
 * 154), so body armor is checked at its catalog weight class when it has one.
 */
function nonProficientArmorAttackComponents(
  doc: CharacterDoc,
  refData: RefData,
  proficiencies: DerivedProficiencies,
): ModifierComponent[] {
  const components: ModifierComponent[] = [];
  for (const inst of doc.build.gear ?? []) {
    const a = inst.armor;
    if (!inst.equipped || !a) continue;
    const acp = armorPieceAcp(a);
    if (!acp) continue;
    const proficient =
      a.slot === "armor"
        ? isArmorTypeProficient(
            proficiencies,
            (inst.armorId && refData.armors[inst.armorId]?.weightClass) || a.type,
          )
        : a.shieldTier
          ? isShieldTierProficient(proficiencies, a.shieldTier)
          : true;
    if (proficient) continue;
    const label = inst.name ?? (a.slot === "armor" ? "Armor" : "Shield");
    components.push(synthetic(`${label} (non-proficient)`, "penalty", acp));
  }
  return components;
}

/**
 * Tower shield's separate −2 penalty on attack rolls (CRB p.153, Tower
 * Shield: "you take a –2 penalty on attack rolls because it is so unwieldy")
 * — independent of proficiency (applies whether or not the wielder is
 * proficient with tower shields) and independent of the shield's armor check
 * penalty already folded into `nonProficientArmorAttackComponents`/
 * `wornAcp`'s ACP handling, so it's a separate flat component rather than
 * routed through either of those. One flat -2 regardless of how many tower
 * shields are (implausibly) equipped at once — PF1 has no rule for stacking
 * a second one.
 */
function towerShieldAttackComponents(doc: CharacterDoc): ModifierComponent[] {
  const hasTowerShield = (doc.build.gear ?? []).some(
    (inst) => inst.equipped && inst.armor?.shieldTier === "tower",
  );
  return hasTowerShield ? [synthetic("Tower shield", "penalty", -2)] : [];
}

/**
 * Builds a ResolvedWeaponAttack for each entry in build.weapons.
 *
 * Attack formula (PF1 CRB):
 *   attack = BAB + ability mod (STR or DEX per attackAbility) + size modifier
 *            + enhancement (or +1 masterwork if enhancement is 0)
 *            + general "attack" / "mattack" / "rattack" changes, plus
 *              "tattack" (thrown weapon attack rolls — see targets.ts; NOT
 *              touch attacks, which PF1 has no separate change target for)
 *              when this instance is both category "ranged" and tagged
 *              "thrown" in its weaponGroups (see isThrownAttack below)
 *            + per-group changes (e.g. `attack.weapon.longsword` from Weapon Focus,
 *              or `attack.weapon.bows` from a semantic weapon-group bonus)
 *            + -4 if non-proficient with the weapon, or if it is improvised
 *              and not waived by Catch Off-Guard / Throw Anything (CRB p. 144)
 *            + -4 for dealing the weapon's other damage mode (nonlethal with a
 *              lethal weapon, lethal with a nonlethal one) unless waived;
 *              see `nonlethal-attacks.ts`
 *            + non-proficient worn armor/shield's ACP (see {@link
 *              nonProficientArmorAttackComponents}) + tower shield's flat -2
 *              (CRB p.153, see {@link towerShieldAttackComponents})
 *
 * Damage bonus (numeric; dice displayed separately):
 *   damage = ability damage [see below]
 *            + enhancement
 *            + any "damage" target changes from the collected modifier set,
 *              plus "twdamage" (thrown weapon damage) under the same
 *              ranged-and-thrown condition as "tattack" above
 *            + per-group changes (e.g. `damage.weapon.longsword` from Weapon Specialization,
 *              or `damage.weapon.bows` from a semantic weapon-group bonus)
 *
 * Per-weapon feat bonuses (Weapon Focus, Weapon Specialization) and semantic
 * weapon-group bonuses (Weapon Training) are both routed via group-specific
 * targets (`attack.weapon.<group>` / `damage.weapon.<group>`) so the regular
 * collect → stack pipeline handles them without special-casing here — see
 * {@link weaponGroupKeys} for how a weapon's matching `<group>` keys are
 * gathered.
 *
 * Ability damage — melee vs. ranged read very differently:
 * - Melee: floor(ability mod × damageMultiplier), STR by default. An explicit
 *   player-set "dex"/"none" override is allowed (e.g. Slashing Grace); when
 *   the stored value is unset or the default "str", Rogue (Unchained)'s
 *   Finesse Training substitutes Dex automatically for a matching weapon —
 *   see {@link rogueFinesseTrainingMatches} — so the player doesn't have to
 *   flip the per-weapon field by hand for the class feature that's supposed
 *   to grant it for free.
 * - Ranged: the default/unset "str" follows the ranged Strength rules — see
 *   {@link rangedStrengthDamage} — and a composite bow whose Strength rating
 *   is above the wielder's Strength modifier takes -2 on attacks (CRB
 *   p. 147). Dex damage applies via an explicit player-set "dex" override, or
 *   automatically for a firearm covered by the Gun Training family — see
 *   {@link gunTrainingMatches}. Ranged ability damage is always ×1 (never
 *   damageMultiplier-scaled; neither rule mentions two-handed scaling), and a
 *   negative modifier applies in full.
 *
 * `w.damageDiceSize` (the size the weapon's `damageDice` was written for,
 * defaulting to `baseSize`, the race size) and `effectiveSize` (the wielder's
 * current size) rewrite the DISPLAYED `damageDice` string when they differ —
 * see {@link scaleWeaponDamageDice} — since the numeric damage bonus above
 * never carries a dice term to begin with.
 */
function computeWeaponAttacks(
  doc: CharacterDoc,
  refData: RefData,
  bab: number,
  sizeAttackMod: number,
  collected: CollectedModifier[],
  proficiencies: DerivedProficiencies,
  flatAttackPenaltyComponents: ModifierComponent[],
  abilityMods: Readonly<Record<AbilityId, number>>,
  substitutions: readonly ActiveStandIn[],
  baseSize: SizeId,
  effectiveSize: SizeId,
  flurry: { mode: FlurryMode; weapons: FlurryWeapons } | undefined,
): ResolvedWeaponAttack[] {
  const flatAttackPenalty = flatAttackPenaltyComponents.reduce((s, c) => s + c.value, 0);
  const weapons = doc.build.weapons ?? [];
  return weapons.map((w) => {
    const category = w.category ?? "melee";
    const enh = w.enhancement ?? 0;
    // Masterwork's +1 attack bonus is implied (and superseded) by any magic
    // enhancement bonus, so it only applies to a non-magical (+0) weapon.
    const masterworkBonus = enh === 0 && w.masterwork ? 1 : 0;
    // An ability substitution applies on top of whichever ability the weapon
    // is already using, so a Str weapon and a Weapon Finesse'd Dex weapon each
    // get the substitution written for their own base ability, and neither
    // gets one written for the other's.
    // Weapon Finesse and the grace feats (Dervish Dance) swap Dex in for Str
    // on this weapon's lines. They are per-weapon-TYPE substitutions, so they
    // can't be registered in `STAND_INS`; see
    // `dex-weapon-feats.ts`. A weapon already on "dex" needs no promotion;
    // one on "str" gets it, since a stored "str" is indistinguishable from
    // the default every picked weapon arrives with — the same "str doesn't
    // block the auto-match" convention `autoFinesseDex` below already uses.
    const dexFeats = dexWeaponFeatSources(doc, refData, w, abilityMods);
    const attackAbility = resolveSubstitution(
      category === "melee" ? "attack.melee" : "attack.ranged",
      w.attackAbility === "str" && dexFeats.attack ? "dex" : w.attackAbility,
      abilityMods,
      substitutions,
    );
    const attackAbilityMod = attackAbility.mod;
    const attackAbilityLabel =
      w.attackAbility === "str" && dexFeats.attack && !attackAbility.substitution
        ? `${abilityLabelFor(attackAbility)} (${dexFeats.attack})`
        : abilityLabelFor(attackAbility);
    const groupKeys = weaponGroupKeys(w);
    // Whether THIS instance represents a thrown attack — the app models one
    // weapon instance with a single fixed category, so "thrown" only applies
    // when the player has this instance set up as a ranged attack AND the
    // weapon's vendored group tags include "thrown" (Foundry's target for
    // thrown weapon attack rolls, `tattack` — see targets.ts). A dagger left
    // at its default "melee" category is being swung, not thrown, so it
    // deliberately does NOT pick up a thrown-only bonus; a player who wants
    // to model throwing it can add a second instance with category "ranged".
    const isThrownAttack = category === "ranged" && groupKeys.includes("thrown");
    // Damage-only: Precise Strike scopes itself by damage type and
    // handedness, which no weapon group expresses.
    const damageKeys =
      (category === "melee" || isThrownAttack) && isPiercingLightOrOneHandedWeapon(w, refData)
        ? [...groupKeys, PIERCING_LIGHT_OR_ONE_HANDED_KEY]
        : groupKeys;
    // An improvised weapon is non-proficient by definition (CRB p. 144), so the
    // flag replaces the normal proficiency check rather than adding to it.
    // Catch Off-Guard (melee) or Throw Anything (ranged) waives the penalty.
    const weaponProfPenalty = w.improvised
      ? waivesImprovisedWeaponPenalty(doc, refData, category)
        ? 0
        : -4
      : isWeaponProficient(proficiencies, w)
        ? 0
        : -4;
    const weaponProfComponents: ModifierComponent[] =
      weaponProfPenalty === 0
        ? []
        : [
            synthetic(
              `${w.name} (${w.improvised ? "improvised weapon" : "non-proficient"})`,
              "penalty",
              weaponProfPenalty,
            ),
          ];

    // General attack changes + per-group feat bonuses (e.g. Weapon Focus via
    // "attack.weapon.<group>", or a semantic weapon-group bonus via "attack.weapon.bows").
    // "tattack" (thrown weapon attack rolls, e.g. Accurate Stance) only joins
    // the ranged line for a weapon actually tagged "thrown" — see isThrownAttack.
    const weaponAttackStack = resolveStack([
      ...forTarget(collected, "attack"),
      ...(category === "melee"
        ? forTarget(collected, "mattack")
        : [
            ...forTarget(collected, "rattack"),
            ...(isThrownAttack ? forTarget(collected, "tattack") : []),
          ]),
      ...weaponGroupModifiers(collected, "attack", groupKeys),
    ]);
    // A composite bow drawn by someone weaker than its rating (CRB p. 147).
    const compositePenalty =
      category === "ranged" && w.strRating !== undefined && abilityMods.str < w.strRating ? -2 : 0;
    // Dealing the mode a weapon isn't made for costs -4 (CRB, Nonlethal Damage).
    const damageMode = weaponDamageMode(doc, refData, w);
    const attackTotal =
      bab +
      attackAbilityMod +
      sizeAttackMod +
      enh +
      masterworkBonus +
      weaponAttackStack.total +
      weaponProfPenalty +
      compositePenalty +
      damageMode.current.penalty +
      flatAttackPenalty;
    const attackComponents: ModifierComponent[] = [
      synthetic("BAB", "base", bab),
      synthetic(attackAbilityLabel, "ability", attackAbilityMod),
      ...(sizeAttackMod !== 0 ? [synthetic("Size", "size", sizeAttackMod)] : []),
      ...(enh !== 0 ? [synthetic(`${w.name} (enhancement)`, "enh", enh)] : []),
      ...(masterworkBonus !== 0
        ? [synthetic(`${w.name} (masterwork)`, "enh", masterworkBonus)]
        : []),
      ...toComponents(weaponAttackStack.modifiers),
      ...weaponProfComponents,
      ...(compositePenalty !== 0
        ? [synthetic(`${w.name} (Strength below its rating)`, "penalty", compositePenalty)]
        : []),
      ...flatAttackPenaltyComponents,
      ...(damageMode.current.penalty !== 0
        ? [
            synthetic(
              `${w.name} (${damageMode.current.nonlethal ? "nonlethal with a lethal weapon" : "lethal with a nonlethal weapon"})`,
              "penalty",
              damageMode.current.penalty,
            ),
          ]
        : []),
    ];

    // Ability-to-damage: STR or DEX. Melee: scaled by damageMultiplier; an
    // unset/default "str" value is auto-promoted to "dex" for a weapon
    // matching Rogue (Unchained)'s Finesse Training. Ranged: the default
    // "str" follows `rangedStrengthDamage`, a Gun Training family match
    // (`gunTrainingMatches`, auto — same "str doesn't block the auto-match"
    // convention as autoFinesseDex) swaps in Dex, and an explicit player-set
    // "dex"/"none" always wins over either.
    const autoFinesseDex =
      (w.damageAbility === undefined || w.damageAbility === "str") &&
      category === "melee" &&
      (rogueFinesseTrainingMatches(doc, w) || dexFeats.damage !== undefined);
    const autoGunTrainingDex =
      (w.damageAbility === undefined || w.damageAbility === "str") &&
      category === "ranged" &&
      gunTrainingMatches(doc, w);
    // Zero is left off entirely, so a strong archer's longbow shows no
    // Strength term rather than a +0 one.
    const rangedStr =
      category === "ranged" && !autoGunTrainingDex && (w.damageAbility ?? "str") === "str"
        ? rangedStrengthDamage(w, groupKeys, abilityMods.str) || undefined
        : undefined;
    const damageAbility: "str" | "dex" | "none" =
      category === "melee"
        ? autoFinesseDex
          ? "dex"
          : (w.damageAbility ?? "str")
        : autoGunTrainingDex || w.damageAbility === "dex"
          ? "dex"
          : rangedStr !== undefined
            ? "str"
            : "none";
    // "none" carries no ability at all, so there is nothing to substitute for.
    // Melee's Str/Dex term can be swapped by a registered ability
    // substitution (Guided, Zen Archer's Perfect Strike, ...); no ranged
    // damage substitution is registered (`stand-ins.ts` has no
    // "damage.ranged" slot — nothing published needs one), so the ranged
    // cases read the modifier directly.
    const resolvedDamageAbility: ResolvedAbility | undefined =
      damageAbility === "none"
        ? undefined
        : category === "melee"
          ? resolveSubstitution("damage.melee", damageAbility, abilityMods, substitutions)
          : damageAbility === "dex"
            ? { ability: "dex", mod: abilityMods.dex }
            : { ability: "str", mod: rangedStr! };
    const damageAbilityMod = resolvedDamageAbility?.mod ?? 0;
    const mult = w.damageMultiplier ?? 1;
    const appliesAbilityDamage = damageAbility === "str" || damageAbility === "dex";
    // The multiplier (1.5× two-handed, 0.5× off-hand) scales a melee Str/Dex
    // BONUS only — a penalty is never multiplied up or reduced (PF1 RAW: the
    // full penalty always applies). Ranged ability damage is always ×1,
    // including a negative modifier applying in full.
    const abilityDamage = !appliesAbilityDamage
      ? 0
      : category === "ranged"
        ? damageAbilityMod
        : damageAbilityMod >= 0
          ? Math.floor(damageAbilityMod * mult)
          : damageAbilityMod;

    // General "damage" target changes + per-group feat bonuses (e.g. Weapon
    // Specialization via "damage.weapon.<group>", or a semantic weapon-group
    // bonus via "damage.weapon.bows"). "wdamage" (all weapon damage),
    // "mwdamage" (melee), "rwdamage" (ranged) come from vendored buffs/
    // conditions (Divine Favor, Rage, sickened, etc.). "twdamage" (thrown)
    // joins the ranged line only for a weapon actually tagged "thrown" (see
    // isThrownAttack above) rather than being approximated onto every ranged
    // line — a longbow doesn't pick up a thrown-only damage bonus.
    const weaponDamageStack = resolveStack([
      ...forTarget(collected, "damage"),
      ...forTarget(collected, "wdamage"),
      ...(category === "melee"
        ? forTarget(collected, "mwdamage")
        : [
            ...forTarget(collected, "rwdamage"),
            ...(isThrownAttack ? forTarget(collected, "twdamage") : []),
          ]),
      ...weaponGroupModifiers(collected, "damage", damageKeys),
    ]);
    const damageTotal =
      abilityDamage + enh + weaponDamageStack.total + (damageMode.nonlethalDamageBonus?.value ?? 0);

    const damageComponents: ModifierComponent[] = [];
    if (appliesAbilityDamage) {
      // The ×multiplier annotation only describes what actually happened —
      // a penalty (see abilityDamage above) isn't scaled, so it gets no label,
      // and ranged ability damage is never scaled at all (see abilityDamage).
      const multLabel =
        category === "melee" && mult !== 1 && damageAbilityMod >= 0 ? ` ×${mult}` : "";
      const abilityLabel = damageAbility === "dex" ? "Dexterity" : "Strength";
      // Name the feat that made this line read Dexterity — a Fencing Grace
      // rapier otherwise shows an unexplained Dex figure where every other
      // melee weapon shows Str. Only for the AUTO promotion: a hand-set
      // "dex" is the player's own doing and needs no explanation.
      const promotedBy =
        damageAbility === "dex" && w.damageAbility !== "dex" && dexFeats.damage
          ? ` (${dexFeats.damage})`
          : "";
      // Why a composite bow's Strength term is smaller than the modifier.
      const capLabel =
        category === "ranged" && damageAbility === "str" && damageAbilityMod < abilityMods.str
          ? ` (rating ${w.strRating})`
          : "";
      damageComponents.push(
        synthetic(`${abilityLabel}${promotedBy}${multLabel}${capLabel}`, "ability", abilityDamage),
      );
    }
    if (enh !== 0) damageComponents.push(synthetic(`${w.name} (enhancement)`, "enh", enh));
    damageComponents.push(...toComponents(weaponDamageStack.modifiers));
    if (damageMode.nonlethalDamageBonus) {
      const { source, value } = damageMode.nonlethalDamageBonus;
      damageComponents.push(synthetic(`${source} (nonlethal)`, "racial", value));
    }

    // Critical hit string: "19–20/×2" or "×2". The range is the stored one
    // unless a feat or class feature widens it — see `crit-range.ts`.
    const critThreat = critThreatRange(doc, refData, w);
    const critRange = critThreat.range;
    const critMult = w.critMult ?? 2;
    const crit = critRange < 20 ? `${critRange}–20/×${critMult}` : `×${critMult}`;

    const iteratives = iterativeSequence(bab, attackTotal);
    const result: ResolvedWeaponAttack = {
      name: w.name,
      category,
      attack: {
        total: attackTotal,
        components: attackComponents,
        ...(iteratives ? { iteratives } : {}),
      },
      damageBonus: { total: damageTotal, components: damageComponents },
      crit,
      ...(critThreat.widenedBy !== undefined ? { critWidenedBy: critThreat.widenedBy } : {}),
    };
    if (damageMode.current.nonlethal) result.nonlethal = true;
    if (w.stowed) result.stowed = true;
    result.damageModeSwitch = {
      to: damageMode.flipped.nonlethal ? "nonlethal" : "lethal",
      penalty: damageMode.flipped.penalty,
      ...(damageMode.flipped.waivedBy ? { waivedBy: damageMode.flipped.waivedBy } : {}),
    };
    // What this weapon overcomes for DR purposes — material, plus, alignment
    // abilities, and a monk's or brawler's unarmed-strike class feature. Left
    // off entirely for the plain steel weapon that bypasses nothing.
    const drBypass = weaponDrBypasses(doc, refData, w);
    if (drBypass.length > 0) result.drBypass = drBypass;
    // The flurry line, for the weapons the character's flurry may be made
    // with. Not `iteratives` plus something: the chained monk's sequence
    // comes off a different base attack bonus entirely.
    if (flurry && isFlurryWeapon(w, flurry.weapons)) {
      result.flurry = flurrySequence(flurry.mode, attackTotal);
    }
    if (appliesAbilityDamage) {
      result.damageAbilityMod = damageAbilityMod;
      // Ranged ability damage is never damageMultiplier-scaled (see
      // abilityDamage above) — reporting `mult` there would misdescribe what
      // was actually applied, so ranged always reports 1.
      result.damageMultiplier = category === "ranged" ? 1 : mult;
    }
    // Display-only dice string, size-scaled when the wielder's effective size
    // (Enlarge/Reduce Person, an active polymorph form) differs from the size
    // `w.damageDice` was written for — see `scaleWeaponDamageDice`. The
    // numeric `damageBonus.total` above never includes a dice term (formula.ts
    // can't evaluate one), so this scaling is purely a display correction.
    if (w.damageDice !== undefined) {
      result.damageDice = scaleWeaponDamageDice(
        softstrikeUnarmedDie(doc, w, baseSize, damageMode.current.nonlethal) ?? w.damageDice,
        w.damageDiceSize ?? baseSize,
        effectiveSize,
      );
    }
    // Range increment (ranged only) and firearm-specific display data
    // (Ultimate Combat) — see WeaponInstance's rangeIncrement/misfire/
    // capacity/firearmEra doc comments. "Firearm" is detected rather than
    // gated on category alone, since it's the presence of these fields (or a
    // "firearms"-tagged group) that actually distinguishes a firearm from a
    // bow or crossbow, both also ranged.
    if (category === "ranged" && w.rangeIncrement !== undefined) {
      result.rangeIncrement = w.rangeIncrement;
    }
    const isFirearm =
      w.misfire !== undefined ||
      w.firearmEra !== undefined ||
      groupKeys.some((g) => g === "firearms" || g.startsWith("firearms-"));
    if (isFirearm) {
      const touchRangeFt =
        w.rangeIncrement !== undefined && w.firearmEra !== undefined
          ? w.rangeIncrement * (w.firearmEra === "early" ? 1 : 5)
          : undefined;
      result.firearm = {
        ...(w.misfire !== undefined ? { misfire: w.misfire } : {}),
        ...(w.capacity !== undefined ? { capacity: w.capacity } : {}),
        ...(touchRangeFt !== undefined ? { touchRangeFt } : {}),
      };
    }
    return result;
  });
}

/**
 * The base melee and ranged attack lines, and the flat attack penalty they
 * share with every per-weapon line. Weapon non-proficiency (-4) is necessarily
 * per-weapon (see {@link computeWeaponAttacks}); the non-proficient
 * armor/shield ACP-on-attack penalty isn't weapon-specific, so it applies here
 * too — same for the tower shield's flat -2 (CRB p.153, see
 * {@link towerShieldAttackComponents}).
 */
function computeAttackLines(
  doc: CharacterDoc,
  refData: RefData,
  proficiencies: DerivedProficiencies,
  bab: number,
  sizeAttackMod: number,
  meleeAttackAbility: ResolvedAbility,
  rangedAttackAbility: ResolvedAbility,
  collected: CollectedModifier[],
): {
  flatAttackPenaltyComponents: ModifierComponent[];
  attack: { melee: ResolvedStat; ranged: ResolvedStat };
} {
  const flatAttackPenaltyComponents = [
    ...nonProficientArmorAttackComponents(doc, refData, proficiencies),
    ...towerShieldAttackComponents(doc),
  ];
  const flatAttackPenalty = flatAttackPenaltyComponents.reduce((s, c) => s + c.value, 0);

  // `attack` applies to both lines; `mattack`/`rattack` are melee/ranged
  // specific (e.g. prone's -4 is melee only).
  const meleeStack = resolveStack([
    ...forTarget(collected, "attack"),
    ...forTarget(collected, "mattack"),
  ]);
  const rangedStack = resolveStack([
    ...forTarget(collected, "attack"),
    ...forTarget(collected, "rattack"),
  ]);
  const meleeComponents: ModifierComponent[] = [
    synthetic("BAB", "base", bab),
    synthetic(abilityLabelFor(meleeAttackAbility), "ability", meleeAttackAbility.mod),
    ...(sizeAttackMod !== 0 ? [synthetic("Size", "size", sizeAttackMod)] : []),
    ...toComponents(meleeStack.modifiers),
    ...flatAttackPenaltyComponents,
  ];
  const rangedComponents: ModifierComponent[] = [
    synthetic("BAB", "base", bab),
    synthetic(abilityLabelFor(rangedAttackAbility), "ability", rangedAttackAbility.mod),
    ...(sizeAttackMod !== 0 ? [synthetic("Size", "size", sizeAttackMod)] : []),
    ...toComponents(rangedStack.modifiers),
    ...flatAttackPenaltyComponents,
  ];
  const meleeTotal =
    bab + meleeAttackAbility.mod + sizeAttackMod + meleeStack.total + flatAttackPenalty;
  const rangedTotal =
    bab + rangedAttackAbility.mod + sizeAttackMod + rangedStack.total + flatAttackPenalty;
  const meleeIteratives = iterativeSequence(bab, meleeTotal);
  const rangedIteratives = iterativeSequence(bab, rangedTotal);
  return {
    flatAttackPenaltyComponents,
    attack: {
      melee: {
        total: meleeTotal,
        components: meleeComponents,
        ...(meleeIteratives ? { iteratives: meleeIteratives } : {}),
      },
      ranged: {
        total: rangedTotal,
        components: rangedComponents,
        ...(rangedIteratives ? { iteratives: rangedIteratives } : {}),
      },
    },
  };
}

/**
 * BAB — computed from class levels alone (no feat/buff in this slice modifies
 * it), so it's available before roll data is built. Vendored formulas (e.g.
 * Monk's Maneuver Training) reference `@attributes.bab.total`.
 */
function computeBab(
  doc: CharacterDoc,
  refData: RefData,
  fractionalBonuses: boolean,
): { bab: number; flurry: { mode: FlurryMode; weapons: FlurryWeapons } | undefined } {
  // The chained monk flurries at "a base attack bonus equal to her monk
  // level", which is her BAB recomputed with the monk levels counting at the
  // full tier — collected alongside the real tiers rather than patched
  // arithmetically afterwards, so fractional base bonuses stay consistent
  // between the two. Every other flurrying class (the unchained monk, already
  // full BAB; a sacred fist) flurries off the real tiers.
  const source = flurryClass(featureClasses(doc), doc.build);
  const babTiers: { tier: BabTier; level: number }[] = [];
  const flurryBabTiers: { tier: BabTier; level: number }[] = [];
  for (const cls of doc.identity.classes) {
    const def = classByTag(refData, cls.tag);
    if (!def) continue;
    // Vigilante's Avenger specialization (Ultimate Intrigue, the "Vigilante
    // Specialization" class feature) reads "gains a base attack bonus equal to
    // his vigilante level instead of using those listed on Table 1-1" — a
    // full-BAB override for vigilante levels specifically, not a global tier
    // change (a multiclassed avenger's OTHER classes still use their own
    // listed tier). `def.bab` is vigilante's normal "med" tier from the
    // vendored data; swapped for "high" only when this class entry IS
    // vigilante levels AND the build chose Avenger.
    const tier =
      cls.tag === "vigilante" && doc.build.vigilanteSpecialization === "avenger" ? "high" : def.bab;
    babTiers.push({ tier, level: cls.level });
    flurryBabTiers.push({
      tier: source?.levelAsBab && cls.tag === source.tag ? CHAINED_FLURRY_BAB_TIER : tier,
      level: cls.level,
    });
  }
  const sumBab = (tiers: readonly { tier: BabTier; level: number }[]): number =>
    fractionalBonuses
      ? fractionalBab(tiers)
      : tiers.reduce((sum, t) => sum + babForLevels(t.tier, t.level), 0);
  // Under fractional base bonuses (Pathfinder Unchained, opt-in per character)
  // the per-class fractions are summed and rounded down once instead of each
  // class rounding down on its own.
  const bab = sumBab(babTiers);
  const mode = source
    ? flurryMode({
        style: source.style,
        level: source.level,
        bab,
        flurryBab: sumBab(flurryBabTiers),
        restriction: source.weapons.restriction,
        ...(source.maxExtraAttacks !== undefined
          ? { maxExtraAttacks: source.maxExtraAttacks }
          : {}),
      })
    : undefined;
  return { bab, flurry: source && mode ? { mode, weapons: source.weapons } : undefined };
}

/**
 * What a CMB/CMD total is built from, kept so a weapon's own maneuver lines
 * can be re-stacked against the same modifiers as the headline ones.
 */
interface ManeuverBasis {
  cmbFloor: number;
  cmbUnconditional: CollectedModifier[];
  cmbScoped: CollectedModifier[];
  cmdFloor: number;
  cmdUnconditional: CollectedModifier[];
  cmdScoped: CollectedModifier[];
}

/**
 * Combat maneuver bonus, combat maneuver defense, and flat-footed CMD, with
 * the per-maneuver conditional lines a `Change.maneuverCategories` scope earns.
 */
function computeManeuvers(
  bab: number,
  strMod: number,
  size: SizeId,
  abilityMods: Record<AbilityId, number>,
  substitutions: readonly ActiveStandIn[],
  collected: CollectedModifier[],
): {
  cmb: number;
  cmd: number;
  cmdFlatFooted: number;
  cmbConditionals: ConditionalTotal[];
  cmdConditionals: ConditionalTotal[];
  basis: ManeuverBasis;
} {
  const sizeSpecial = specialSizeMod(size);
  // A maneuver-scoped modifier (Change.maneuverCategories — "+2 on attempts
  // to trip") is held out of the headline stack, same as a save-category
  // scope is held out of a save's headline total — applying it unconditionally
  // would inflate every other maneuver too.
  // A combat maneuver is an attack roll that adds "any bonuses you currently
  // have on attack rolls due to spells, feats, and other effects" (CRB p. 199),
  // so general `attack` modifiers (Bless, shaken) count; melee- and
  // ranged-only ones depend on how the maneuver is made and stay out.
  const cmbAllMods = [...forTarget(collected, "cmb"), ...forTarget(collected, "attack")];
  const cmbUnconditional = cmbAllMods.filter((m) => (m.maneuverCategories?.length ?? 0) === 0);
  const cmbScoped = cmbAllMods.filter((m) => (m.maneuverCategories?.length ?? 0) > 0);
  const cmbStack = resolveStack(cmbUnconditional);
  // Tiny or smaller creatures use Dex in place of Str for CMB (CRB p.199);
  // Agile Maneuvers (APG p.150, "you can use your Dexterity modifier instead
  // of your Strength modifier when calculating your Combat Maneuver Bonus")
  // extends the same swap to any size. Both are ability SUBSTITUTIONS (not
  // additive bonuses), so both route through `resolveSubstitution` — the size
  // rule sets `cmbBaseAbility` first, then the feat (if present) competes
  // against whichever ability that leaves in place, per
  // `resolveSubstitution`'s highest-wins convention (see `stand-ins.ts`'s
  // doc comment). For a Tiny-or-smaller character (already
  // on Dex) Agile Maneuvers is simply a no-op, matching RAW — there's nothing
  // left to substitute. CMD's own Str term is unaffected by either — neither
  // Agile Maneuvers nor the size rule targets the "cmd" slot, only "cmb".
  const cmbBaseAbility = SIZE_LADDER.indexOf(size) <= SIZE_LADDER.indexOf("tiny") ? "dex" : "str";
  const cmbAbility = resolveSubstitution("cmb", cmbBaseAbility, abilityMods, substitutions);
  const cmbAbilityMod = cmbAbility.mod;
  const cmbFloor = bab + cmbAbilityMod + sizeSpecial;
  const cmb = cmbFloor + cmbStack.total;
  const cmbConditionals = maneuverConditionalTotals(cmbFloor, cmbUnconditional, cmbScoped);

  // CMD = 10 + BAB + Str + Dex + special size mod, auto-including any of the
  // eight RAW-named AC bonus types (CMD_AC_TYPES above), any "ac" PENALTY
  // regardless of type ("any penalties to a creature's AC also apply to its
  // CMD" — CRB p.199), plus whatever carries an explicit "cmd"-target change.
  // Read from the same `collected` "ac" modifiers computeAc reads (armor/
  // shield/natural bonuses live under the separate "aac"/"sac"/"nac" targets,
  // so filtering to bare "ac" already excludes them without a category check).
  //
  // Some vendored sources (Iron Mask, the Deflection Aura buff, monk's
  // Wis-to-AC class feature) carry BOTH a generic "ac" change and their own
  // explicit "cmd" change with an identical formula. Auto-deriving both would
  // double-count, so a source with an explicit "cmd" change is excluded from
  // the auto-derivation entirely (the explicit change wins for that source —
  // dedup by sourceId/source, matching the provenance key `collect.ts`
  // already stamps on every modifier). The two pools are then stacked
  // together in one `resolveStack` pass, so cross-pool same-type competition
  // (e.g. an explicit cmd deflection bonus vs. a separate deflection ring)
  // still resolves to the highest per type, per RAW.
  //
  // Note: neither `cmb` nor `cmd` carries a components/provenance array on
  // DerivedSheet (unlike `ac.components`), so a deduped auto-derivation has
  // nothing to mark `applied: false` on — it's simply absent from the sum.
  const explicitCmdMods = forTarget(collected, "cmd");
  const explicitCmdSourceIds = new Set(explicitCmdMods.map((m) => m.sourceId ?? m.source));
  // The auto-derived-from-AC pool never carries a maneuver scope — only an
  // explicit "cmd"-target Change can name one — but an explicit change CAN,
  // so it's split the same way `cmbAllMods` is above before either stack
  // is built.
  const explicitCmdUnconditional = explicitCmdMods.filter(
    (m) => (m.maneuverCategories?.length ?? 0) === 0,
  );
  const explicitCmdScoped = explicitCmdMods.filter((m) => (m.maneuverCategories?.length ?? 0) > 0);
  // An AC-category-scoped modifier (Change.acCategories) is conditional and
  // held out of headline AC, so it must not leak into headline CMD either —
  // and it earns no CMD conditional line (AC categories describe attacks,
  // not maneuvers; only Change.maneuverCategories feeds cmdConditionals).
  const autoCmdFromAc = forTarget(collected, "ac").filter(
    (m) =>
      (m.acCategories?.length ?? 0) === 0 &&
      (m.value < 0 || CMD_AC_TYPES.has(m.type.toLowerCase())) &&
      !explicitCmdSourceIds.has(m.sourceId ?? m.source),
  );
  const cmdUnconditionalMods = [...autoCmdFromAc, ...explicitCmdUnconditional];
  const cmdStack = resolveStack(cmdUnconditionalMods);
  // CMD's Dex term is substitutable via the "cmd" slot (see the "AC" comment
  // above) — unlike "ac", nothing sets a non-Dex base here, since CMD has no
  // size-based substitution equivalent to CMB's Tiny-or-smaller rule.
  const cmdDexAbility = resolveSubstitution("cmd", "dex", abilityMods, substitutions);
  const cmdFloor = 10 + bab + strMod + cmdDexAbility.mod + sizeSpecial;
  const cmd = cmdFloor + cmdStack.total;
  const cmdConditionals = maneuverConditionalTotals(
    cmdFloor,
    cmdUnconditionalMods,
    explicitCmdScoped,
  );

  // Flat-footed CMD (CRB p.199, same "Flat-Footed" sidebar that defines
  // flat-footed AC): loses the Dexterity bonus and any dodge bonus feeding
  // `cmd` above, but a Dex/dodge PENALTY still counts (penalties always
  // apply) — mirrors `computeAc`'s `flatFooted` derivation exactly. CMD has
  // no `components` array to filter post hoc (see the note above), so the
  // dodge exclusion happens on the input modifier list instead of on stacked
  // output. Uses `cmdDexAbility.mod` rather than raw Dex for the same reason
  // `computeAc`'s flat-footed line does — a substituted ability's penalty
  // still applies even when its bonus doesn't (the oracle's Nature's
  // Whispers spells this out for AC: "any condition that would cause you to
  // lose your Dexterity modifier... instead causes you to lose your Charisma
  // modifier"; CMD follows the same logic since it shares the same Dex term).
  const flatFootedDexMod = Math.min(cmdDexAbility.mod, 0);
  const flatFootedCmdMods = cmdUnconditionalMods.filter(
    (m) => !isDodgeBonusType(m.type) || m.value < 0,
  );
  const flatFootedCmdStack = resolveStack(flatFootedCmdMods);
  const cmdFlatFooted =
    10 + bab + strMod + flatFootedDexMod + sizeSpecial + flatFootedCmdStack.total;
  return {
    cmb,
    cmd,
    cmdFlatFooted,
    cmbConditionals,
    cmdConditionals,
    basis: {
      cmbFloor,
      cmbUnconditional,
      cmbScoped,
      cmdFloor,
      cmdUnconditional: cmdUnconditionalMods,
      cmdScoped: explicitCmdScoped,
    },
  };
}

/** The maneuvers that can target a weapon rather than its wielder. */
const WEAPON_TARGETED_MANEUVERS = ["disarm", "sunder"] as const;

/**
 * A weapon's own maneuver totals, when a `cmb.weapon.<group>` or
 * `cmd.weapon.<group>` bonus matches one of its group keys: CMB for a
 * maneuver made with it, and CMD against an attempt to disarm or sunder it.
 * A `cmd.weapon.<group>` bonus only ever applies to those two maneuvers, so
 * it needs no `maneuverCategories` of its own.
 */
function weaponManeuvers(
  basis: ManeuverBasis,
  groupKeys: readonly string[],
  collected: CollectedModifier[],
): WeaponManeuvers | undefined {
  const cmbMods = weaponGroupModifiers(collected, "cmb", groupKeys);
  const cmdMods = weaponGroupModifiers(collected, "cmd", groupKeys);
  if (cmbMods.length === 0 && cmdMods.length === 0) return undefined;

  const cmbUnconditional = [
    ...basis.cmbUnconditional,
    ...cmbMods.filter((m) => (m.maneuverCategories?.length ?? 0) === 0),
  ];
  const cmbScoped = [
    ...basis.cmbScoped,
    ...cmbMods.filter((m) => (m.maneuverCategories?.length ?? 0) > 0),
  ];
  const cmb = basis.cmbFloor + resolveStack(cmbUnconditional).total;
  const cmbConditionals = maneuverConditionalTotals(basis.cmbFloor, cmbUnconditional, cmbScoped);

  // Re-stacked from scratch per maneuver, like `maneuverConditionalTotals`,
  // but every one of the two gets a line: this is the weapon's own CMD for
  // them, not a delta from the headline.
  const byTotal = new Map<number, string[]>();
  for (const key of WEAPON_TARGETED_MANEUVERS) {
    const total =
      basis.cmdFloor +
      resolveStack([
        ...basis.cmdUnconditional,
        ...basis.cmdScoped.filter((m) => m.maneuverCategories?.includes(key)),
        ...cmdMods,
      ]).total;
    const bucket = byTotal.get(total);
    if (bucket) bucket.push(key);
    else byTotal.set(total, [key]);
  }
  const cmd = [...byTotal.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([total, categories]) => ({
      total,
      categories,
      labels: categories.map(maneuverCategoryLabel),
    }));

  return { cmb, ...(cmbConditionals.length > 0 ? { cmbConditionals } : {}), cmd };
}

/**
 * Speeds — start from race base, then apply per-mode targets. Each mode "foo"
 * listens to "fooSpeed" (e.g. fly → "flySpeed") so feat/feature bonuses can
 * slot in via the same evalChange path used for other stats.
 */
function computeSpeeds(
  doc: CharacterDoc,
  refData: RefData,
  race: Race | undefined,
  baseSpeeds: Readonly<Record<string, number>>,
  collected: CollectedModifier[],
  encumbrance: DerivedEncumbrance | undefined,
): Record<string, number> {
  const speeds: Record<string, number> = { ...baseSpeeds };
  applySpeedTarget(speeds, collected, "land", "landSpeed");
  applySpeedTarget(speeds, collected, "fly", "flySpeed");
  applySpeedTarget(speeds, collected, "swim", "swimSpeed");
  applySpeedTarget(speeds, collected, "climb", "climbSpeed");
  applySpeedTarget(speeds, collected, "burrow", "burrowSpeed");
  // Encumbrance (optional rule) and worn medium/heavy ARMOR (always-on core
  // rule — unlike encumbrance, not settings-gated) both reduce land speed per
  // the RAW "Table: Speed" mapping. The two don't stack: PF1 RAW reduces speed
  // to the SAME tabled value regardless of which condition triggers it, so
  // this is a single reduction gated by "either applies," not two sequential
  // ones (chaining the table twice would over-reduce, e.g. 30 -> 20 -> 15).
  // Takes the lower of the tabled value and whatever the above targets already
  // produced (e.g. a "set" effect like Slow) — RAW load/armor speed penalties
  // apply only to land speed, not fly/swim/etc.
  //
  // Slow and Steady (d20pfsrd core Dwarf/Duergar trait): "base speed is never
  // modified by armor or encumbrance" — both reductions above are skipped
  // entirely when the race has the trait (and hasn't swapped it away via an
  // alternate racial trait), so a dwarf in full plate keeps her full 20 ft.
  const armorSpeedPenalty =
    heaviestWornArmorType(doc) > Math.max(1, armorTrainingSpeedType(doc, refData, collected));
  const slowAndSteady = hasSlowAndSteady(doc, race);
  if (
    !slowAndSteady &&
    (encumbrance?.speedPenalty || armorSpeedPenalty) &&
    speeds.land !== undefined
  ) {
    speeds.land = Math.min(speeds.land, encumberedSpeed(speeds.land));
  }
  return speeds;
}

/**
 * Heaviest armor type a fighter moves at normal speed in (CRB p. 55, Armor
 * Training): medium once Armor Training is gained, heavy from 7th level.
 * Keyed to the feature's own modifiers, so an archetype that trades Armor
 * Training away loses the speed too. 0 when the character has none.
 */
function armorTrainingSpeedType(
  doc: CharacterDoc,
  refData: RefData,
  collected: CollectedModifier[],
): number {
  const featureId = classByTag(refData, "fighter")?.features.find(
    (g) => g.uuid === ARMOR_TRAINING_GRANT_UUID,
  )?.featureId;
  if (!featureId || !collected.some((m) => m.target === "mDexA" && m.sourceId === featureId)) {
    return 0;
  }
  const fighterLevel = classFeatureLevel(doc, "fighter");
  return fighterLevel >= 7 ? 3 : 2;
}

/**
 * Active polymorph-family transformation — resolved sheet for display:
 * natural-attack lines (BAB/Str/size math done here, since `bab`/`strMod`/
 * `sizeAttackMod` are only available at this point in `compute`) plus the
 * tier/option's honesty-bar context notes and the gear-melding disclaimer. The
 * ability-score/natural-armor adjustments themselves are NOT duplicated here —
 * they already flow through `abilities.*.components`/`ac.components` via
 * `collect.ts`.
 */
function computeActiveForm(
  doc: CharacterDoc,
  bab: number,
  strMod: number,
  sizeAttackMod: number,
  collected: CollectedModifier[],
): DerivedActiveForm | undefined {
  let activeForm: DerivedActiveForm | undefined;
  if (doc.live.activeForm) {
    const af = doc.live.activeForm;
    const option = polymorphFormOption(af.tier, af.creatureType, af.size, af.element);
    const tierDef = POLYMORPH_TIERS[af.tier as PolymorphTier];
    // A polymorph form's attacks ARE natural attacks, so nattack/ndamage
    // (Change targets aimed at "natural attack rolls"/"natural attack
    // damage" — see targets.ts) fold in here too; the general attack/damage
    // buckets deliberately don't — see computePolymorphAttacks' doc comment.
    const formNattackTotal = resolveStack(forTarget(collected, "nattack")).total;
    const formNdamageTotal = resolveStack(forTarget(collected, "ndamage")).total;
    activeForm = {
      tier: af.tier,
      tierName: tierDef?.name ?? af.tier,
      creatureType: af.creatureType,
      size: af.size,
      element: af.element,
      formName: af.formName,
      naturalArmor: option?.naturalArmor ?? 0,
      attacks: computePolymorphAttacks(
        bab,
        strMod,
        sizeAttackMod,
        af.naturalAttacks ?? [],
        formNattackTotal,
        formNdamageTotal,
      ),
      notes: [
        ...(tierDef?.notes ?? []),
        ...(option?.notes ?? []),
        "Polymorph melds some worn/carried gear into the new form (PF1 RAW) — this app does not auto-suppress armor/gear bonuses; adjust equipped gear by hand if needed.",
      ],
      playerNotes: af.notes,
      unresolved: option === undefined,
    };
  }
  return activeForm;
}

/* ----------------------------------------------------------------- compute */

export function compute(inputDoc: CharacterDoc, refData: RefData): DerivedSheet {
  // Feats a class hands over outright (swashbuckler finesse's Weapon Finesse,
  // a gunslinger's Gunsmithing, monk's Improved Unarmed Strike) are folded
  // into `build.feats` once, here, so every feat-reading path below treats
  // them as feats the character has — which is what the rules say they are.
  // Never written back to the stored document; see `granted-feats.ts`.
  const doc = withGrantedFeats(inputDoc, refData);
  const level = totalLevel(doc);
  const race = refData.races[doc.identity.race];
  // Pre-buff base speeds, threaded into rollData so set-formulas (Slow,
  // Debilitating Injury, ...) that reference `@movement.<mode>.total`
  // evaluate against real values instead of the missing-path default of 0.
  // Race base only (not race + passive bonuses) — see buildRollData's doc comment.
  const baseSpeeds = race?.speeds ?? { land: 30 };

  // Read by both BAB and the saves below, so it stays out here.
  const fractionalBonuses = doc.build.settings?.fractionalBonuses ?? false;
  const { bab, flurry } = computeBab(doc, refData, fractionalBonuses);

  const baseSize: SizeId = race?.size ?? "med";

  // Bootstrap: resolve ability-targeting changes against base scores, then build
  // the final roll data and re-collect everything against the final abilities.
  const bootRollData = buildRollData(doc, refData, undefined, baseSpeeds, bab);
  const bootCollected = collectModifiers(doc, refData, bootRollData);
  const bootAbilities = computeAbilities(doc, bootCollected);

  // Effective size category from a relative "size"-target Change (Enlarge/
  // Reduce Person, ...), or an active polymorph form's absolute override (see
  // the final `size` computation below for the full rationale) — resolved
  // once here from the BOOT pass so encumbrance (next) can size its carrying-
  // capacity multiplier correctly. `collect.ts`'s size-shifting changes are
  // flat/unconditional formulas in the vendored slice (never ability- or
  // encumbrance-level-dependent), so the boot-pass value matches the final
  // one computed below in every case this app's data actually exercises.
  const bootSizeShift = Math.trunc(
    forTarget(bootCollected, "size").reduce((s, m) => s + m.value, 0),
  );
  const bootSize: SizeId = doc.live.activeForm
    ? doc.live.activeForm.size
    : shiftSize(baseSize, bootSizeShift);

  // Encumbrance (optional rule — default off). Computed from the BOOT-pass
  // Strength (already reflects racial/item/buff ability changes, via the same
  // collected-modifier pass as everything else) so the resulting
  // `@attributes.encumbrance.level` can feed the FINAL roll data below, which
  // is what vendored formulas (e.g. monk's Wis-to-AC gate) actually evaluate
  // against. Uses `bootSize` (see above) rather than `baseSize` so a Large
  // Enlarge Person shift actually reaches the carrying-capacity size
  // multiplier — `carryAdjustments` (Ant Haul, Enlarge/Reduce's own
  // carryStr/carryMult) folds in on top from the same boot-pass collected
  // modifiers, for the same circularity reason.
  const encumbranceEnabled = doc.build.settings?.encumbranceEnabled ?? false;
  const encumbrance = encumbranceEnabled
    ? computeEncumbrance(
        doc,
        refData,
        bootAbilities.str.total,
        bootSize,
        carryAdjustments(bootCollected),
      )
    : undefined;
  const encumbranceLevel = encumbrance ? encumbranceLevelFor(encumbrance.tier) : 0;

  const rollData = buildRollData(doc, refData, bootAbilities, baseSpeeds, bab, encumbranceLevel);
  const collected = collectModifiers(doc, refData, rollData);
  const abilities = computeAbilities(doc, collected);

  // Enlarge/Reduce Person and similar effects shift the character along the
  // size ladder; round toward zero (a +1.5 or -0.5 step isn't a thing PF1
  // formulas produce, but be defensive) and clamp at the ladder's ends.
  const sizeShift = Math.trunc(forTarget(collected, "size").reduce((s, m) => s + m.value, 0));
  let size: SizeId = shiftSize(baseSize, sizeShift);
  // A polymorph-family transformation (`live.activeForm`) replaces the size
  // ladder's result outright: the form's size is an unconditional, absolute
  // replacement per PF1 RAW, not a relative shift like Enlarge Person's own
  // "size" change above. Simultaneously combining a size-shifting spell with a
  // polymorph effect is a rare table edge case this app doesn't try to
  // adjudicate — the form's size simply wins while active. Applied even when
  // the form's tier/creatureType/size/element combination itself doesn't
  // resolve to a known `PolymorphFormOption` (`collect.ts` contributes no
  // ability/NA changes in that case, but the player's chosen size is still
  // meaningful on its own).
  if (doc.live.activeForm) size = doc.live.activeForm.size;
  const sizeAttackMod = SIZE_AC_MOD[size];

  const strMod = abilities.str.mod;

  // Stand-ins ("use Int in place of Dex for AC") — see `stand-ins.ts`.
  // Resolved once here and threaded into each term that can be substituted;
  // a term with no matching stand-in keeps the ability the rules give it.
  const abilityMods = Object.fromEntries(
    ABILITY_IDS.map((id) => [id, abilities[id].mod]),
  ) as Record<AbilityId, number>;
  const substitutions = collectStandIns(doc, refData, rollData);
  const meleeAttackAbility = resolveSubstitution("attack.melee", "str", abilityMods, substitutions);
  const rangedAttackAbility = resolveSubstitution(
    "attack.ranged",
    "dex",
    abilityMods,
    substitutions,
  );
  const initAbility = resolveSubstitution("init", "dex", abilityMods, substitutions);
  const refAbility = resolveSubstitution("save.ref", "dex", abilityMods, substitutions);
  const willAbility = resolveSubstitution("save.will", "wis", abilityMods, substitutions);

  // Saves
  const saves = {
    fort: computeSave(
      "fort",
      doc.identity.classes,
      refData,
      { ability: "con", mod: abilities.con.mod },
      collected,
      fractionalBonuses,
    ),
    ref: computeSave(
      "ref",
      doc.identity.classes,
      refData,
      refAbility,
      collected,
      fractionalBonuses,
    ),
    will: computeSave(
      "will",
      doc.identity.classes,
      refData,
      willAbility,
      collected,
      fractionalBonuses,
    ),
  };

  // Proficiency — class/feat/race grants. The non-proficient armor/shield
  // attack penalty derived from them comes back out of the attack lines below,
  // since the per-weapon lines need it too.
  const proficiencies = deriveProficiencies(doc, refData);
  const { flatAttackPenaltyComponents, attack } = computeAttackLines(
    doc,
    refData,
    proficiencies,
    bab,
    sizeAttackMod,
    meleeAttackAbility,
    rangedAttackAbility,
    collected,
  );

  // AC. The Dexterity line is substitutable via the "ac" slot; CMD's own Dex
  // term (below, the separate "cmd" slot) does NOT automatically follow it —
  // Mind Over Metal reads "for determining her Armor Class" only, so an
  // "ac"-only substitution leaves CMD alone. A substitution written for both
  // (the oracle's Nature's Whispers: "to your Armor Class and CMD") is
  // registered on both slots instead, and resolves independently below. (CMB's
  // own ability term has its own registered substitution — Agile Maneuvers —
  // unrelated to either of these.)
  const acAbility = resolveSubstitution("ac", "dex", abilityMods, substitutions);
  const ac = computeAc(doc, size, acAbility, collected, encumbrance);

  // CMB / CMD
  const { cmb, cmd, cmdFlatFooted, cmbConditionals, cmdConditionals, basis } = computeManeuvers(
    bab,
    strMod,
    size,
    abilityMods,
    substitutions,
    collected,
  );

  // Initiative
  const initStack = resolveStack(forTarget(collected, "init"));
  const initiative: ResolvedStat = {
    total: initAbility.mod + initStack.total,
    components: [
      synthetic(abilityLabelFor(initAbility), "ability", initAbility.mod),
      ...toComponents(initStack.modifiers),
    ],
  };

  // HP
  const hp = computeHp(doc, refData, abilities.con.mod, collected);

  const speeds = computeSpeeds(doc, refData, race, baseSpeeds, collected, encumbrance);

  // Arcane spell failure — display-only, only for arcane casters.
  const arcaneSpellFailure = computeArcaneSpellFailure(doc);
  const castingBlocked = witchPatronCastingBlock(doc, refData);

  // Skills
  const skills = computeSkills(
    doc,
    refData,
    abilityMods,
    substitutions,
    size,
    collected,
    encumbrance,
  );

  // Per-weapon attack lines. `baseSize`/`size` (base race size vs. the
  // wielder's current EFFECTIVE size, covers both a relative "size" Change
  // from Enlarge/Reduce Person and an active polymorph form's absolute
  // override, since both are already folded into `size` above by this point)
  // feed `scaleWeaponDamageDice`'s displayed-dice rewrite.
  const attacks = computeWeaponAttacks(
    doc,
    refData,
    bab,
    sizeAttackMod,
    collected,
    proficiencies,
    flatAttackPenaltyComponents,
    abilityMods,
    substitutions,
    baseSize,
    size,
    flurry,
  );
  // `attacks` is `build.weapons` mapped one-to-one.
  (doc.build.weapons ?? []).forEach((w, i) => {
    const maneuvers = weaponManeuvers(basis, weaponGroupKeys(w), collected);
    if (maneuvers) attacks[i]!.maneuvers = maneuvers;
  });

  // The PC's own body's natural attacks (bite, claws, ...) from a racial
  // trait/class feature/archetype feature/feat grant — see
  // `pc-natural-attacks/index.ts`. Undefined both when the character has no
  // grants and while an active polymorph form replaces her own body.
  const naturalAttacks = derivePcNaturalAttacks(
    doc,
    refData,
    bab,
    strMod,
    sizeAttackMod,
    size,
    collected,
    flatAttackPenaltyComponents,
  );
  // A natural attack the character's flurry may be made with (Wild Flurry's
  // shifter claws) carries its own sequence, the same way a qualifying
  // weapon's line does.
  if (flurry) {
    for (const line of naturalAttacks ?? []) {
      if (isFlurryNaturalAttack(line.name, flurry.weapons)) {
        line.flurry = flurrySequence(flurry.mode, line.attackBonus);
      }
    }
  }

  attachPrecisionRiders(doc, collected, attacks, naturalAttacks);

  // Kinetic blast lines (Occult Adventures) — every simple blast known plus
  // every composite qualified for, resolved with the live Elemental Overflow
  // bonus that scales with burn currently held. Empty for non-kineticists.
  const burnFeature = classFeatureByTag(refData, "burn");
  const kineticBlasts = computeKineticBlasts(doc, refData, {
    bab,
    sizeAttackMod,
    collected,
    abilityMods,
    substitutions,
    currentBurn: burnFeature ? (doc.live.resources[burnFeature.id]?.used ?? 0) : 0,
  });

  // DR / energy resistance / spell resistance — display-only.
  const defenses = computeDefenses(doc, refData, collected);

  // Special senses (darkvision, low-light vision, scent, ...) — display-only.
  const senses = computeSenses(collected);

  const activeForm = computeActiveForm(doc, bab, strMod, sizeAttackMod, collected);

  // Enemy-facing ability DCs (hex, channel energy, bomb, cruelty, mesmerist
  // trick, Stunning Fist, Quivering Palm) — computed from the FINAL pass's
  // abilities/collected/rollData so a belt-of-intellect-style ability change
  // reaches these DCs like everything else on the sheet. `familyDCs` feeds
  // `resolveClassFeatures` below so a hex/cruelty contextNote's substituted
  // number agrees with the panel.
  const { dcs: abilityDCs, familyDCs } = computeAbilityDCs(
    doc,
    refData,
    abilities,
    collected,
    rollData,
  );

  // Spell-DC and caster-level-check bonuses — pure folds over `collected`
  // (no doc/refData inputs), so like the ability DCs above they see the
  // final pass's modifiers. Both come back undefined (field omitted) when
  // nothing targets them, which is every non-caster character.
  const spellDCs = computeSpellDCs(collected);
  const clChecks = computeClChecks(collected);
  const concentration = computeConcentration(doc, refData, abilityMods, collected);

  // Castable spell-like-ability rows (racial innates, heritage traits, class
  // features, feats) — derived from the final pass's abilities so score
  // gates (Gnome Magic's Charisma 11) and DC mods see buffs/items.
  const spellLikeAbilities = deriveSpellLikeAbilities(
    doc,
    refData,
    abilities as Parameters<typeof deriveSpellLikeAbilities>[2],
  );

  // Slot / spells-known count edits the web's casting model folds into its
  // slot math (level-gated only, so base scores suffice), and fixed
  // bonus-known-spell grants its known-spell merges append.
  const castingAdjustments = resolveCastingAdjustments(doc, refData);
  const bonusKnownSpells = resolveBonusKnownSpells(doc, refData);

  // Generic stat overrides (bounded allowlist)
  const overrides = doc.build.settings?.statOverrides ?? {};
  const { classFeatures, activeArchetypes } = resolveClassFeatures(
    doc,
    refData,
    abilities,
    familyDCs,
    stackedSneakAttackDice(collectPrecisionSources(doc, collected)),
  );
  const situationalNotes = collectSituationalNotes(doc, refData, classFeatures);
  const sheet = {
    schemaVersion: SCHEMA_VERSION,
    level,
    abilities,
    bab,
    saves,
    ac,
    cmb,
    cmd,
    cmdFlatFooted,
    ...(cmbConditionals.length > 0 ? { cmbConditionals } : {}),
    ...(cmdConditionals.length > 0 ? { cmdConditionals } : {}),
    initiative,
    attack,
    attacks,
    ...(flurry ? { flurry: flurry.mode } : {}),
    ...(naturalAttacks ? { naturalAttacks } : {}),
    kineticBlasts,
    hp,
    speeds,
    skills,
    classFeatures,
    activeArchetypes,
    ranger: computeRanger(doc),
    defenses,
    senses,
    encumbrance,
    size,
    activeForm,
    arcaneSpellFailure,
    ...(castingBlocked ? { castingBlocked } : {}),
    proficiencies,
    ...(abilityDCs.length > 0 ? { abilityDCs } : {}),
    ...(spellDCs ? { spellDCs } : {}),
    ...(clChecks ? { clChecks } : {}),
    ...(concentration.length > 0 ? { concentration } : {}),
    ...(spellLikeAbilities.length > 0 ? { spellLikeAbilities } : {}),
    ...(castingAdjustments.length > 0 ? { castingAdjustments } : {}),
    ...(bonusKnownSpells !== undefined ? { bonusKnownSpells } : {}),
    ...(situationalNotes.length > 0 ? { situationalNotes } : {}),
  };

  for (const [key, val] of Object.entries(overrides)) {
    if (!STAT_OVERRIDE_KEYS.has(key)) continue;
    const overrideComp: ModifierComponent = {
      source: "Manual override",
      type: "override",
      value: val,
      applied: true,
    };
    switch (key) {
      case "hp.max":
        sheet.hp = { ...sheet.hp, max: val, components: [...sheet.hp.components, overrideComp] };
        break;
      case "ac.normal": {
        const acOverrideComp: AcComponent = { ...overrideComp, category: "generic" };
        sheet.ac = {
          ...sheet.ac,
          normal: val,
          components: [...sheet.ac.components, acOverrideComp],
        };
        break;
      }
      case "speeds.land":
        sheet.speeds = { ...sheet.speeds, land: val };
        break;
      case "initiative.total":
        sheet.initiative = {
          ...sheet.initiative,
          total: val,
          components: [...sheet.initiative.components, overrideComp],
        };
        break;
      case "bab":
        sheet.bab = val;
        break;
      case "cmd":
        sheet.cmd = val;
        break;
      case "cmb":
        sheet.cmb = val;
        break;
      case "saves.fort.total":
        sheet.saves = {
          ...sheet.saves,
          fort: {
            ...sheet.saves.fort,
            total: val,
            components: [...sheet.saves.fort.components, overrideComp],
          },
        };
        break;
      case "saves.ref.total":
        sheet.saves = {
          ...sheet.saves,
          ref: {
            ...sheet.saves.ref,
            total: val,
            components: [...sheet.saves.ref.components, overrideComp],
          },
        };
        break;
      case "saves.will.total":
        sheet.saves = {
          ...sheet.saves,
          will: {
            ...sheet.saves.will,
            total: val,
            components: [...sheet.saves.will.components, overrideComp],
          },
        };
        break;
    }
  }

  return sheet;
}
