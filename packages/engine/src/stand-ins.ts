/**
 * Stand-ins: rules that let one thing count as another. PF1 phrases a whole
 * family of abilities this way, and none of them is a bonus, so none of them
 * can be a `Change` (which only ever adds to a target):
 *
 * - **ability**: one ability modifier feeds a term in place of another
 *   (Student of War's Mind Over Metal, Int for Dex to AC; the oracle's Lore
 *   Keeper, Cha for Int on Knowledge checks).
 * - **skill**: one skill's total replaces another's (Versatile Performance,
 *   Perform (sing) for Bluff and Sense Motive).
 * - **feat**: the character counts as having a feat when qualifying for
 *   other feats (a charger's Natural Mount, Mounted Combat).
 * - **classLevels**: levels in one class count as levels in another for feat
 *   prerequisites (a brawler's Martial Training, fighter and monk).
 * - **prereqAbility**: an ability score is read differently for feat
 *   prerequisites (a swashbuckler's Cha in place of Int for combat feats).
 *
 * The vendored monk "AC Bonus (MNK)" shows why the ability kind matters: it
 * really is additive, Wis on top of Dex, whereas Mind Over Metal replaces the
 * Dex line outright. Both read as "Wis/Int to AC" in prose.
 *
 * {@link collectStandIns} walks every source a character can hold one from
 * and returns the ones whose gate holds. `compute()` resolves the ability and
 * skill kinds; the feat, class-level and prereq-ability kinds only matter to
 * feat prerequisites, which the web layer evaluates through
 * {@link prereqStandIns}.
 *
 * ## Keys
 *
 * {@link STAND_INS} is keyed by the granting entry's name slug
 * ({@link featNameSlug}) where that name is unambiguous, which survives data
 * rebuilds that reshuffle Foundry ids. Archetype features are keyed by their
 * `ArchetypeFeature.id` instead (three different magus archetypes each have a
 * "Fighter Training"), and so are character and vendored racial traits and any class
 * feature whose name is generic ("Bonus Feat"), by id or grant uuid.
 *
 * ## Two substitutions on one term
 *
 * Published text almost never stacks two on one term, so this takes the
 * highest resulting modifier (ties keep the base ability): the reading that
 * never leaves a character worse off than the "can use" text they read. A
 * `mandatory` stand-in ("uses her Charisma modifier on Will saves instead")
 * replaces the base ability even when it is lower.
 */

import type { AbilityId, CharacterDoc, Feat, RefData, SkillId } from "@pf1/schema";

import { activeArchetypeSwaps, collectGrantedFeatures } from "./archetypes.js";
import { featNameSlug } from "./feat-effects.js";
import { tryEvaluateFormula, type RollData } from "./formula.js";
import { withGrantedFeats } from "./granted-feats.js";
import { ORACLE_REVELATIONS } from "./oracle-revelations.js";
import { archetypeFeaturesOf, classByTag } from "./refdata-index.js";
import { buildRollData } from "./rolldata.js";
import { SKILL_GROUPS, skillBaseId } from "./tables.js";
import { resolveTraitDef } from "./traits.js";
import {
  activeVersatilePerformanceGrant,
  activeVersatilePerformances,
  PERFORM_TYPES,
  VERSATILE_PERFORMANCE_GRANTS,
} from "./versatile-performance.js";
import { classFeatureLevel, featureClasses } from "./class-feature-level.js";

/**
 * A derived term whose ability modifier can be substituted.
 *
 * `ac` is AC's Dexterity line only. CMD's Dex term is the separate `cmd`
 * slot, because RAW splits on exactly this: Mind Over Metal reads "for
 * determining her Armor Class" and stops, Nature's Whispers names "Armor
 * Class and CMD". `cmb` is CMB's ability term (Agile Maneuvers); the
 * Tiny-or-smaller swap (CRB p. 199) stays in `compute.ts` since it is a size
 * rule, not a granted feature. The attack/damage slots apply to every weapon.
 *
 * `skill.<x>` covers one skill: `x` is a skill id (`per`), a parameterized
 * instance (`pro.herbalist`), a parameterized family (`pro`, every instance),
 * or a {@link SKILL_GROUPS} alias (`knowledge`).
 *
 * Weapon-restricted substitutions (Zen Archer's bow-only Wis to hit) would
 * need a per-weapon predicate and are not built; Weapon Finesse and its kin
 * have their own per-weapon route in `dex-weapon-feats.ts`.
 */
export type SubstitutionSlot =
  | "ac"
  | "init"
  | "attack.melee"
  | "attack.ranged"
  | "damage.melee"
  | "cmb"
  | "cmd"
  | "save.ref"
  | "save.will"
  | `skill.${string}`;

/** One ability-for-ability swap on one slot. */
export interface AbilityStandIn {
  kind: "ability";
  slot: SubstitutionSlot;
  /**
   * The ability the rules normally use for this slot. The swap only fires
   * when this matches the ability actually in play, so "Int in place of Dex"
   * does nothing to a Str-based weapon's attack roll.
   */
  from: AbilityId;
  to: AbilityId;
  /**
   * Foundry-dialect gate; applies only when it evaluates nonzero. Absent
   * means unconditional; a formula that fails to evaluate means "not now".
   */
  condition?: string;
  /** Replaces the base ability even when lower ("uses X instead of Y"). */
  mandatory?: boolean;
  /**
   * A penalty on the replaced ability still applies on top ("If you have a
   * Strength penalty, you must apply both your Strength penalty and your
   * Dexterity modifier": Graceful Athlete).
   */
  keepPenalty?: boolean;
}

/** One skill's total standing in for another's. */
export interface SkillStandIn {
  kind: "skill";
  /** The skill whose check this replaces. */
  skill: SkillId;
  /** The skill instance whose total is used instead. */
  from: SkillId;
}

/** Counts as having a feat when qualifying for feats. */
export interface FeatStandIn {
  kind: "feat";
  /** {@link featNameSlug} of the feat. */
  feat: string;
}

/** Levels counted as levels of another class when qualifying for feats. */
export interface ClassLevelStandIn {
  kind: "classLevels";
  classTag: string;
  /**
   * The class whose levels are being converted. Two stand-ins converting the
   * same class's levels overlap rather than add (a kensai's Fighter Training
   * and the magus's own both count magus levels), so only the larger counts;
   * stand-ins from different classes add to each other and to real levels.
   */
  fromClass: string;
  /** Formula for how many levels. */
  levels: string;
  /** Only for feats tagged Combat. */
  combatFeatsOnly?: boolean;
}

/** An ability score read differently when qualifying for feats. */
export interface PrereqAbilityStandIn {
  kind: "prereqAbility";
  ability: AbilityId;
  /** Use this ability's score instead, when higher. */
  use?: AbilityId;
  /** The score counts as at least this. */
  atLeast?: number;
  /** The score counts as this much higher. */
  plus?: number;
  /** Only for feats tagged Combat. */
  combatFeatsOnly?: boolean;
}

export type StandIn =
  | AbilityStandIn
  | SkillStandIn
  | FeatStandIn
  | ClassLevelStandIn
  | PrereqAbilityStandIn;

/** A stand-in matched to a character, with the granting entry's display name. */
export type ActiveStandIn = StandIn & { source: string };

/** Clean-room from the published rules; see the module comment for keys. */
export const STAND_INS: Readonly<Record<string, readonly StandIn[]>> = {
  // Student of War 2: "when a student of war is using armor or a shield, she
  // can use her Intelligence modifier in place of her Dexterity modifier for
  // determining her Armor Class." `@armor.type`/`@shield.type` are 0 when
  // nothing of that kind is worn.
  "mind-over-metal": [
    {
      kind: "ability",
      slot: "ac",
      from: "dex",
      to: "int",
      condition: "if(or(gte(@armor.type, 1), gte(@shield.type, 1)), 1, 0)",
    },
  ],
  // APG p. 150: Dex instead of Str "when calculating your Combat Maneuver Bonus."
  "agile-maneuvers": [{ kind: "ability", slot: "cmb", from: "str", to: "dex" }],
  // Oracle (Lore) Sidestep Secret and (Lunar) Prophetic Armor: Cha instead of
  // Dex "to your Armor Class and all Reflex saving throws." Worn armor's max
  // Dex already caps whichever ability feeds the AC line.
  "sidestep-secret": [
    { kind: "ability", slot: "ac", from: "dex", to: "cha" },
    { kind: "ability", slot: "save.ref", from: "dex", to: "cha" },
  ],
  "prophetic-armor": [
    { kind: "ability", slot: "ac", from: "dex", to: "cha" },
    { kind: "ability", slot: "save.ref", from: "dex", to: "cha" },
  ],
  // Oracle (Nature) Nature's Whispers: Cha instead of Dex "to your Armor Class
  // and CMD." No Reflex clause.
  "nature-s-whispers": [
    { kind: "ability", slot: "ac", from: "dex", to: "cha" },
    { kind: "ability", slot: "cmd", from: "dex", to: "cha" },
  ],
  // Oracle (Lore) Lore Keeper: Cha instead of Int on all Knowledge checks.
  "lore-keeper": [{ kind: "ability", slot: "skill.knowledge", from: "int", to: "cha" }],
  // Oracle (Intrigue) Whispered Glimpses: Cha instead of Wis on Perception
  // and Sense Motive.
  "whispered-glimpses": [
    { kind: "ability", slot: "skill.per", from: "wis", to: "cha" },
    { kind: "ability", slot: "skill.sen", from: "wis", to: "cha" },
  ],
  // Conversion inquisition: "You use your Wisdom modifier instead of your
  // Charisma modifier when making Bluff, Diplomacy, and Intimidate checks."
  "charm-of-wisdom": [
    { kind: "ability", slot: "skill.blf", from: "cha", to: "wis", mandatory: true },
    { kind: "ability", slot: "skill.dip", from: "cha", to: "wis", mandatory: true },
    { kind: "ability", slot: "skill.int", from: "cha", to: "wis", mandatory: true },
  ],
  // Heresy inquisition: the same, on Bluff and Intimidate.
  "righteous-infiltration": [
    { kind: "ability", slot: "skill.blf", from: "cha", to: "wis", mandatory: true },
    { kind: "ability", slot: "skill.int", from: "cha", to: "wis", mandatory: true },
  ],
  // Empiricist 2: "uses his Intelligence modifier instead of the skill's
  // typical ability for all Disable Device, Perception, Sense Motive, and Use
  // Magic Device checks." The gather-information Diplomacy clause is scoped
  // to one use of the skill and stays rules text.
  "investigator:empiricist:ceaseless-observation:2": [
    { kind: "ability", slot: "skill.dev", from: "dex", to: "int", mandatory: true },
    { kind: "ability", slot: "skill.per", from: "wis", to: "int", mandatory: true },
    { kind: "ability", slot: "skill.sen", from: "wis", to: "int", mandatory: true },
    { kind: "ability", slot: "skill.umd", from: "cha", to: "int", mandatory: true },
  ],
  // Lamplighter 3: "He can use his Intelligence modifier in place of his
  // Dexterity modifier on initiative checks."
  "investigator:lamplighter:ready-for-the-revelation:3": [
    { kind: "ability", slot: "init", from: "dex", to: "int" },
  ],
  // Pei Zin practitioner: "uses her Charisma modifier in place of her Wisdom
  // modifier when attempting Profession (herbalist) checks."
  "oracle:pei-zin-practitioner:master-herbalist:1": [
    { kind: "ability", slot: "skill.pro.herbalist", from: "wis", to: "cha", mandatory: true },
  ],
  // Psychic marauder 2: "uses her Charisma modifier on Will saves instead of
  // her Wisdom modifier."
  "psychic:psychic-marauder:skewed-mentality:2": [
    { kind: "ability", slot: "save.will", from: "wis", to: "cha", mandatory: true },
  ],
  // Graceful Athlete: Dex instead of Str on Climb and Swim, keeping any Str
  // penalty.
  "graceful-athlete": [
    { kind: "ability", slot: "skill.clm", from: "str", to: "dex", keepPenalty: true },
    { kind: "ability", slot: "skill.swm", from: "str", to: "dex", keepPenalty: true },
  ],
  // Cunning Liar (Any City) trait: Int or Wis in place of Cha on Bluff checks.
  unv2smjzMnDXHpcr: [
    { kind: "ability", slot: "skill.blf", from: "cha", to: "int" },
    { kind: "ability", slot: "skill.blf", from: "cha", to: "wis" },
  ],
  // Empathic Diplomat (Qadira, Osirion) trait: "You modify your Diplomacy
  // checks using your Wisdom modifier, not your Charisma modifier."
  OBuaWV4mNvcYfOkr: [
    { kind: "ability", slot: "skill.dip", from: "cha", to: "wis", mandatory: true },
  ],

  // Brawler 1, Martial Training: "counts her total brawler levels as both
  // fighter levels and monk levels for the purpose of qualifying for feats."
  "martial-training": [
    {
      kind: "classLevels",
      classTag: "fighter",
      fromClass: "brawler",
      levels: "@classes.brawler.level",
    },
    {
      kind: "classLevels",
      classTag: "monk",
      fromClass: "brawler",
      levels: "@classes.brawler.level",
    },
  ],
  // Brawler: an Int under 13 "counts as 13 for the purpose of meeting the
  // prerequisites of combat feats."
  "brawler-s-cunning": [
    { kind: "prereqAbility", ability: "int", atLeast: 13, combatFeatsOnly: true },
  ],
  "brawler:battle-dancer:dancer-s-cunning:1": [
    { kind: "prereqAbility", ability: "int", use: "cha", combatFeatsOnly: true },
  ],
  // Magus 10: "counts 1/2 his total magus level as his fighter level for the
  // purpose of qualifying for feats. If he has levels in fighter, these
  // levels stack."
  "fighter-training": [
    {
      kind: "classLevels",
      classTag: "fighter",
      fromClass: "magus",
      levels: "floor(@classes.magus.level / 2)",
    },
  ],
  // Kensai 7: "counts his magus level -3 as his fighter level".
  "magus:kensai:fighter-training:7": [
    {
      kind: "classLevels",
      classTag: "fighter",
      fromClass: "magus",
      levels: "@classes.magus.level - 3",
    },
  ],
  // Myrmidarch 7: magus level -3; "At 10th level, the myrmidarch treats his
  // magus levels as fighter levels".
  "magus:myrmidarch:fighter-training:7": [
    {
      kind: "classLevels",
      classTag: "fighter",
      fromClass: "magus",
      levels: "if(gte(@classes.magus.level, 10), @classes.magus.level, @classes.magus.level - 3)",
    },
  ],
  // Eldritch knight: "treats her eldritch knight levels as fighter levels".
  // The arcane-class half names whichever class she qualified with, which
  // the document doesn't record.
  "diverse-training": [
    {
      kind: "classLevels",
      classTag: "fighter",
      fromClass: "eldritchKnight",
      levels: "@classes.eldritchKnight.level",
    },
  ],
  // Sentinel 2, Bonus Feat: "Sentinel levels stack with fighter levels for
  // the purpose of qualifying for feats with a fighter level prerequisite."
  "prestige-feature:vp1VzQpH7ADN0qLp": [
    {
      kind: "classLevels",
      classTag: "fighter",
      fromClass: "sentinel",
      levels: "@classes.sentinel.level",
    },
  ],
  // Swashbuckler 4: "Swashbuckler levels are considered fighter levels for
  // the purpose of meeting combat feat prerequisites."
  "bonus-feats-swa": [
    {
      kind: "classLevels",
      classTag: "fighter",
      fromClass: "swashbuckler",
      levels: "@classes.swashbuckler.level",
      combatFeatsOnly: true,
    },
  ],
  // Collegiate initiate 5: "Her arcanist levels count as wizard levels for the
  // purpose of satisfying feat prerequisites".
  "arcanist:magaambyan-initiate:spell-mastery:5": [
    {
      kind: "classLevels",
      classTag: "wizard",
      fromClass: "arcanist",
      levels: "@classes.arcanist.level",
    },
  ],

  // Swashbuckler 1: "she can use her Charisma score in place of Intelligence
  // as a prerequisite for combat feats." The Weapon Finesse half is a real
  // feat grant (`granted-feats.ts`).
  "swashbuckler-finesse": [
    { kind: "prereqAbility", ability: "int", use: "cha", combatFeatsOnly: true },
  ],
  "cavalier:daring-champion:champion-s-finesse:1": [
    { kind: "prereqAbility", ability: "int", use: "cha", combatFeatsOnly: true },
  ],
  // Kinetic knight: Con in place of Int "when qualifying for combat feats",
  // and "counts as having Combat Expertise for the purpose of feat
  // prerequisites."
  "kineticist:kinetic-knight:kinetic-warrior:1": [
    { kind: "prereqAbility", ability: "int", use: "con", combatFeatsOnly: true },
    { kind: "feat", feat: "combat-expertise" },
  ],
  // Sword-devil 3: Cha in place of Int for combat feats, and counts as having
  // Weapon Finesse.
  "ranger:sword-devil:slashing-fury:3": [
    { kind: "prereqAbility", ability: "int", use: "cha", combatFeatsOnly: true },
    { kind: "feat", feat: "weapon-finesse" },
  ],
  // Vexing trickster 2: an Int under 13 counts as 13 for combat feats.
  "mesmerist:vexing-trickster:trickster-s-ego:2": [
    { kind: "prereqAbility", ability: "int", atLeast: 13, combatFeatsOnly: true },
  ],
  // Human alternate racial trait Powerful Presence: "treats her Charisma
  // score as 2 points higher for the purpose of meeting feat prerequisites."
  eomWW6BaxOUSLd6M: [{ kind: "prereqAbility", ability: "cha", plus: 2 }],

  // Knight of Ozem 4: "counts as having these feats [Disruptive and
  // Spellbreaker] for the purposes of qualifying for feats".
  "thwart-foul-magic": [
    { kind: "feat", feat: "disruptive" },
    { kind: "feat", feat: "spellbreaker" },
  ],
  // Charger: "counts as having the Mounted Combat feat only for the purpose
  // of meeting feat prerequisites".
  "cavalier:charger:natural-mount:1": [{ kind: "feat", feat: "mounted-combat" }],
  // Extemporaneous channeler: "considered to have the Catch Off-Guard and
  // Throw Anything feats for the purpose of meeting prerequisites."
  "occultist:extemporaneous-channeler:improvisational-combatant:1": [
    { kind: "feat", feat: "catch-off-guard" },
    { kind: "feat", feat: "throw-anything" },
  ],
  // Tengu alternate racial trait Claw Attack: "treated as having the
  // Improved Unarmed Strike feat for the purpose of qualifying for other feats."
  NuCT6chK7Td1ef47: [{ kind: "feat", feat: "improved-unarmed-strike" }],
  // Halfling alternate racial trait Resourceful: "counts as the Catch Off
  // Guard or Throw Anything feats for the purpose of qualifying for feats."
  tf7HYWI0ohY5oSpe: [
    { kind: "feat", feat: "catch-off-guard" },
    { kind: "feat", feat: "throw-anything" },
  ],
};

/**
 * Every stand-in the character currently holds: from granted class features
 * (archetype swaps respected, level-gated), active archetypes' own features,
 * feats, character traits, vendored racial traits, picked oracle revelations,
 * domain/school/inquisition powers, and Versatile Performance picks.
 */
export function collectStandIns(
  doc: CharacterDoc,
  refData: RefData,
  rollData: RollData,
  registry: Readonly<Record<string, readonly StandIn[]>> = STAND_INS,
): ActiveStandIn[] {
  const found: ActiveStandIn[] = [];
  const seen = new Set<string>();

  const consider = (keys: readonly string[], name: string) => {
    for (const key of keys) {
      const defs = registry[key];
      if (!defs) continue;
      // One entry reached by two routes (a feature both granted and picked)
      // must not count twice: class-level stand-ins add up.
      if (seen.has(key)) return;
      seen.add(key);
      for (const def of defs) {
        if (
          def.kind === "ability" &&
          def.condition !== undefined &&
          !(tryEvaluateFormula(def.condition, rollData) ?? 0)
        ) {
          continue;
        }
        found.push({ ...def, source: name });
      }
      return;
    }
  };

  const archetypeSwaps = activeArchetypeSwaps(doc, refData);
  for (const cls of featureClasses(doc)) {
    const classDef = classByTag(refData, cls.tag);
    if (!classDef) continue;
    for (const grant of classDef.features) {
      if (grant.level > cls.level || !grant.resolved) continue;
      if (archetypeSwaps.has(grant.uuid)) continue;
      const feature = refData.classFeatures[grant.featureId];
      if (feature) consider([grant.uuid, featNameSlug(feature.name)], feature.name);
    }
  }

  for (const archetypeId of doc.build.archetypes ?? []) {
    const archetype = refData.archetypes[archetypeId];
    if (!archetype) continue;
    const clsLevel = classFeatureLevel(doc, archetype.classTag);
    for (const f of archetypeFeaturesOf(refData, archetypeId)) {
      if (f.level <= clsLevel) consider([f.id], f.name);
    }
  }

  for (const featId of doc.build.feats ?? []) {
    const feat = refData.feats[featId];
    if (feat) consider([featNameSlug(feat.name)], feat.name);
  }

  for (const traitId of doc.build.traits ?? []) {
    const trait = resolveTraitDef(traitId, refData);
    if (trait) consider([traitId, featNameSlug(trait.name)], trait.name);
  }

  const race = refData.races[doc.identity.race];
  if (race) {
    for (const id of doc.build.vendoredRacialTraits ?? []) {
      const trait = refData.racialTraits[id];
      if (trait?.race.includes(race.name)) consider([id], trait.name);
    }
  }

  const oracleLevel = classFeatureLevel(doc, "oracle");
  if (oracleLevel > 0 && doc.build.oracleMystery) {
    for (const revelationId of doc.build.oracleRevelations ?? []) {
      const revelation = ORACLE_REVELATIONS[revelationId];
      if (!revelation || revelation.mysteryTag !== doc.build.oracleMystery) continue;
      consider([featNameSlug(revelation.name)], revelation.name);
    }
  }

  for (const gf of collectGrantedFeatures(doc, refData)) {
    const kind = gf.origin?.kind;
    if (kind === "domain" || kind === "school" || kind === "inquisition") {
      consider([featNameSlug(gf.grant.name)], gf.grant.name);
    }
  }

  for (const { classTag } of VERSATILE_PERFORMANCE_GRANTS) {
    const grant = activeVersatilePerformanceGrant(doc, refData, classTag, archetypeSwaps);
    if (!grant) continue;
    for (const { instanceId, type } of activeVersatilePerformances(doc, grant)) {
      for (const skill of PERFORM_TYPES[type].skills) {
        found.push({ kind: "skill", skill, from: instanceId, source: "Versatile Performance" });
      }
    }
  }

  return found;
}

/** Which ability feeds a slot, and where that came from. */
export interface ResolvedAbility {
  ability: AbilityId;
  mod: number;
  /** The substitution that won, if any; absent when the base ability applies. */
  substitution?: ActiveStandIn & AbilityStandIn;
}

/** True when a stand-in registered on `registered` applies to the term `slot`. */
function slotCovers(registered: SubstitutionSlot, slot: SubstitutionSlot): boolean {
  if (registered === slot) return true;
  if (!registered.startsWith("skill.") || !slot.startsWith("skill.")) return false;
  const want = registered.slice("skill.".length);
  const id = slot.slice("skill.".length);
  return want === skillBaseId(id) || (SKILL_GROUPS[want]?.includes(id) ?? false);
}

/**
 * Resolve one slot's ability modifier. `baseAbility` is what the rules use
 * absent any substitution; passing it explicitly is what lets a weapon
 * already on Dex through Weapon Finesse ignore a "Wis in place of Str" swap.
 */
export function resolveSubstitution(
  slot: SubstitutionSlot,
  baseAbility: AbilityId,
  abilityMods: Readonly<Record<AbilityId, number>>,
  standIns: readonly ActiveStandIn[],
): ResolvedAbility {
  const candidates: { sub: ActiveStandIn & AbilityStandIn; mod: number }[] = [];
  for (const sub of standIns) {
    if (sub.kind !== "ability" || sub.from !== baseAbility || !slotCovers(sub.slot, slot)) continue;
    const penalty = sub.keepPenalty ? Math.min(0, abilityMods[baseAbility]) : 0;
    candidates.push({ sub, mod: abilityMods[sub.to] + penalty });
  }
  let best: ResolvedAbility = { ability: baseAbility, mod: abilityMods[baseAbility] };
  let forced = false;
  for (const { sub, mod } of candidates) {
    if (!sub.mandatory) continue;
    if (!forced || mod > best.mod) best = { ability: sub.to, mod, substitution: sub };
    forced = true;
  }
  for (const { sub, mod } of candidates) {
    if (!sub.mandatory && mod > best.mod) best = { ability: sub.to, mod, substitution: sub };
  }
  return best;
}

/** Human-readable ability name for derived-sheet component provenance. */
export const ABILITY_LABEL: Readonly<Record<AbilityId, string>> = {
  str: "Strength",
  dex: "Dexterity",
  con: "Constitution",
  int: "Intelligence",
  wis: "Wisdom",
  cha: "Charisma",
};

/* ------------------------------------------------------------ prerequisites */

/** An effective value for a prerequisite, and the stand-ins that raised it. */
export interface PrereqValue {
  value: number;
  /** The character's own value, before any stand-in. */
  own: number;
  /** Granting entries' names; empty when the real value stands. */
  via: string[];
}

/**
 * What the character counts as having when qualifying for feats. `combatFeat`
 * says whether the feat being checked is tagged Combat ({@link isCombatFeat}),
 * the scope several stand-ins limit themselves to.
 */
export interface PrereqStandIns {
  /** Feats counted as held, by {@link featNameSlug}, to the granting entry's name. */
  feats: ReadonlyMap<string, string>;
  /** Effective level in `classTag`: real levels, plus unchained and stand-in levels. */
  classLevel(classTag: string, combatFeat: boolean): PrereqValue;
  /** Effective score, given the character's real ability totals. */
  abilityScore(
    ability: AbilityId,
    totals: Readonly<Record<AbilityId, number>>,
    combatFeat: boolean,
  ): PrereqValue;
}

export function isCombatFeat(feat: Feat): boolean {
  return feat.tags.includes("Combat");
}

/**
 * Prerequisite stand-ins for one character, built once and queried per feat.
 * Granted feats are folded in first, as `compute()` does. Pathfinder
 * Unchained's barbarian, monk, rogue and summoner replace their base classes,
 * so their levels count as levels in the base class.
 */
export function prereqStandIns(doc: CharacterDoc, refData: RefData): PrereqStandIns {
  const withGrants = withGrantedFeats(doc, refData);
  const rollData = buildRollData(withGrants, refData);
  const standIns = collectStandIns(withGrants, refData, rollData);
  const inScope = (s: { combatFeatsOnly?: boolean }, combat: boolean) =>
    !s.combatFeatsOnly || combat;

  const feats = new Map<string, string>();
  const classLevels: { s: ClassLevelStandIn & { source: string }; levels: number }[] = [];
  const prereqAbilities: (PrereqAbilityStandIn & { source: string })[] = [];
  for (const s of standIns) {
    if (s.kind === "feat") {
      if (!feats.has(s.feat)) feats.set(s.feat, s.source);
    } else if (s.kind === "classLevels") {
      const levels = Math.max(0, Math.floor(tryEvaluateFormula(s.levels, rollData) ?? 0));
      if (levels > 0) classLevels.push({ s, levels });
    } else if (s.kind === "prereqAbility") {
      prereqAbilities.push(s);
    }
  }

  return {
    feats,
    classLevel(classTag, combatFeat) {
      let own = 0;
      let value = 0;
      const via: string[] = [];
      for (const c of doc.identity.classes) {
        if (c.tag === classTag) own += c.level;
        else if (c.tag === `${classTag}Unchained`) {
          value += c.level;
          via.push(classByTag(refData, c.tag)?.name ?? c.tag);
        }
      }
      value += own;
      const best = new Map<string, { levels: number; source: string }>();
      for (const { s, levels } of classLevels) {
        if (s.classTag !== classTag || !inScope(s, combatFeat)) continue;
        const prior = best.get(s.fromClass);
        if (!prior || levels > prior.levels) best.set(s.fromClass, { levels, source: s.source });
      }
      for (const { levels, source } of best.values()) {
        value += levels;
        via.push(source);
      }
      return { value, own, via };
    },
    abilityScore(ability, totals, combatFeat) {
      const own = totals[ability];
      const adjusted = (a: AbilityId): { value: number; via: string[] } => {
        const via: string[] = [];
        let value = totals[a];
        for (const s of prereqAbilities) {
          if (s.ability !== a || !s.plus || !inScope(s, combatFeat)) continue;
          value += s.plus;
          via.push(s.source);
        }
        return { value, via };
      };
      let best = { ...adjusted(ability), own };
      for (const s of prereqAbilities) {
        if (s.ability !== ability || !inScope(s, combatFeat)) continue;
        const candidate = s.use
          ? adjusted(s.use).value
          : s.atLeast !== undefined
            ? s.atLeast
            : undefined;
        if (candidate !== undefined && candidate > best.value) {
          best = { value: candidate, own, via: [s.source] };
        }
      }
      return best;
    },
  };
}
