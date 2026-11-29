/**
 * Monk Flurry of Blows — the live attack sequence, clean-room from the
 * published PF1 rules.
 *
 * Two different features share the name, and they are not variants of each
 * other:
 *
 *  - **Chained monk** (CRB): a full-attack action making extra unarmed/monk-
 *    weapon attacks, "taking a -2 penalty on all of her attack rolls, as if
 *    using the Two-Weapon Fighting feat", with a second extra attack at 8th
 *    ("as if using Improved Two-Weapon Fighting") and a third at 15th ("as if
 *    using Greater Two-Weapon Fighting"). "For the purpose of these attacks,
 *    the monk's base attack bonus is equal to her monk level."
 *  - **Unchained monk** (Pathfinder Unchained): one extra attack at the
 *    monk's highest base attack bonus, a second at 11th, no penalty and no
 *    base-attack-bonus substitution (the unchained monk is already full BAB).
 *
 * The extra attacks land differently, which is why one shared "extraAttacks"
 * number isn't enough to describe both. The chained monk's extras duplicate
 * the top-most attacks of her monk-level iterative sequence from the top
 * down — the printed flurry column at 8th is +6/+6/+1/+1, not +6/+6/+6/+1.
 * The unchained monk's extras are all at his highest bonus, haste-style:
 * +8/+8/+3 at 8th, +11/+11/+11/+6/+1 at 11th.
 *
 * Unlike two-weapon fighting (`two-weapon-fighting.ts`), flurry IS emitted by
 * `compute()`: it's a property of the character, not a per-round grip choice,
 * so the qualifying weapons carry their flurry line and a saved roll only has
 * to say whether this bookmark is the flurry one.
 */

import type { BabTier, CharacterDoc, FlurryMode, FlurryStyle } from "@pf1/schema";

import { soheiTrainedGroups } from "./sohei.js";
import { isUnarmedStrikeWeapon, normalizeWeaponGroup } from "./weapon-groups.js";

/** The chained monk's flat penalty on every flurry attack, at every level. */
const CHAINED_FLURRY_PENALTY = -2;

/** What a character's flurry may be made with. */
export interface FlurryWeapons {
  /** Unarmed strikes qualify. */
  unarmed: boolean;
  /** Vendored weapon groups (normalized slugs) whose every weapon qualifies. */
  groups: readonly string[];
  /** Single weapons, by their normalized `WeaponInstance.group` tag ("light-mace"). */
  weapons?: readonly string[];
  /** Weapon entries the player marked improvised qualify. */
  improvised?: boolean;
  /** Natural attack lines that qualify, by display name ("Claw"). */
  naturalAttacks?: readonly string[];
  /** Only a ranged weapon entry qualifies: a thrown dagger, not the same dagger in melee. */
  rangedOnly?: boolean;
  /** At-table reminder of the whole list. */
  restriction: string;
}

const MONK_WEAPONS: FlurryWeapons = {
  unarmed: true,
  groups: ["monk"],
  restriction: "unarmed strikes or monk weapons only",
};

interface FlurryGrant {
  style: FlurryStyle;
  /** The chained monk's "base attack bonus is equal to her monk level". */
  levelAsBab: boolean;
  /** A cap on the extra attacks, below the monk's own progression. */
  maxExtraAttacks?: number;
}

/** Class tags that grant Flurry of Blows, and which of the two features they grant. */
const FLURRY_CLASSES: Readonly<Record<string, FlurryGrant>> = {
  monk: { style: "chained", levelAsBab: true },
  monkUnchained: { style: "unchained", levelAsBab: false },
};

/**
 * Archetypes granting the (chained) monk's Flurry of Blows to a class without
 * one, at that class's level.
 */
const FLURRY_GRANTING_ARCHETYPES: Readonly<Record<string, FlurryGrant>> = {
  // Sacred fist (Advanced Class Guide): "the sacred fist's attack bonus from
  // warpriest levels does not count as his warpriest level", so the extra
  // attacks and penalty apply but BAB stays the real one.
  "warpriest:sacred-fist": { style: "chained", levelAsBab: false },
  // Elemental ascetic (Occult Origins), Elemental Flurry: "he can make a
  // flurry of blows as the monk class feature", with no carve-out, so the
  // whole feature including monk level as base attack bonus.
  "kineticist:elemental-ascetic": { style: "chained", levelAsBab: true },
};

/**
 * Jistkan artificer's Flurrying Arm magus arcana: "He gains the flurry of
 * blows monk class ability, treating his class level as his monk level. A
 * Jistkan artificer makes only one additional attack when he uses flurry of
 * blows."
 */
const FLURRYING_ARM_ARCANA = "flurrying_arm";
const FLURRYING_ARM: FlurryGrant = { style: "chained", levelAsBab: true, maxExtraAttacks: 1 };

/** Archetypes whose rules text says "This ability replaces flurry of blows." */
const FLURRY_REPLACING_ARCHETYPES: ReadonlySet<string> = new Set([
  // Flurry of Maneuvers adds combat maneuvers, not attacks.
  "monk:maneuver-master",
  "monk:master-of-many-styles",
  "monk:sensei",
  "monk:tetori",
  "monk:water-dancer",
]);

/** Archetypes that change what a flurry may be made with. */
const FLURRY_WEAPON_ARCHETYPES: Readonly<Record<string, FlurryWeapons>> = {
  // "only when using a bow ... He may not make a flurry of blows with his
  // unarmed attacks or any other weapons."
  "monk:zen-archer": {
    unarmed: false,
    groups: ["bows"],
    restriction: "bows only, without Rapid Shot or Manyshot",
  },
  // "as long as he's attacking with thrown weapons. He can't make a flurry of
  // blows with his unarmed attacks or any other weapons."
  "monk:far-strike-monk": {
    unarmed: false,
    groups: ["thrown"],
    rangedOnly: true,
    restriction: "thrown weapons only, without Rapid Shot",
  },
  // Improvised weapons count only when the player marks the entry; monk
  // weapons are excluded outright.
  "monk:monk-of-the-empty-hand": {
    unarmed: true,
    groups: [],
    improvised: true,
    restriction: "unarmed strikes or improvised weapons only",
  },
  "monk:hellcat": {
    ...MONK_WEAPONS,
    weapons: ["light-mace"],
    restriction: "unarmed strikes, monk weapons, or a light mace",
  },
  // Wild Flurry: shifter claws (which replace unarmed strike) or the
  // archetype's own proficiency list.
  "monk:menhir-guardian": {
    unarmed: false,
    groups: [],
    weapons: ["club", "dagger", "dart", "quarterstaff", "sickle", "shortspear", "sling", "spear"],
    naturalAttacks: ["Claw"],
    restriction:
      "shifter claws, club, dagger, dart, quarterstaff, sickle, shortspear, sling, or spear",
  },
  // "He must use only his fists to make this flurry, no matter what other
  // abilities he possesses."
  "kineticist:elemental-ascetic": {
    unarmed: true,
    groups: [],
    restriction: "unarmed strikes with kinetic fist only",
  },
};

/**
 * Prestige classes whose levels add to a flurry's level, and the flurrying
 * classes they stack with (`undefined` = any). Champion of Irori, Martial
 * Artist: "class levels stack with monk levels for determining the effect of
 * his ... flurry of blows". Student of Perfection, Martial Artist: "If a
 * student of perfection has ... flurry of blows ... from previous levels, his
 * class levels in this prestige class stack with those levels".
 */
const FLURRY_STACKING_CLASSES: Readonly<Record<string, readonly string[] | undefined>> = {
  championOfIrori: ["monk", "monkUnchained"],
  studentOfPerfection: undefined,
};

/** The class driving a character's flurry, and what it flurries with. */
export interface FlurrySource {
  tag: string;
  style: FlurryStyle;
  /** Flurry level: the granting class's levels plus any stacking prestige levels. */
  level: number;
  /** The granting class's levels count at {@link CHAINED_FLURRY_BAB_TIER} for the flurry. */
  levelAsBab: boolean;
  maxExtraAttacks?: number;
  weapons: FlurryWeapons;
}

type FlurryBuild = Pick<
  CharacterDoc["build"],
  "archetypes" | "magusArcana" | "soheiWeaponTrainingGroups"
>;

/**
 * Which class drives a character's flurry, or `undefined` for a character
 * with none: no monk levels, no archetype or arcana granting one, or an
 * archetype that replaced it. Archetype ids are `<classTag>:<slug>`. A
 * character with two flurrying classes (two monks, or a monk/sacred fist,
 * neither of which stacks with the other) flurries off whichever has more
 * levels, unchained winning a tie.
 */
export function flurryClass(
  classes: readonly { tag: string; level: number }[],
  build: FlurryBuild,
): FlurrySource | undefined {
  const archetypeIds = build.archetypes ?? [];
  const candidates: FlurrySource[] = [];
  for (const c of classes) {
    if (c.level <= 0) continue;
    const own = archetypeIds.filter((id) => id.startsWith(`${c.tag}:`));
    if (own.some((id) => FLURRY_REPLACING_ARCHETYPES.has(id))) continue;
    const grant =
      FLURRY_CLASSES[c.tag] ??
      own.map((id) => FLURRY_GRANTING_ARCHETYPES[id]).find((g) => g !== undefined) ??
      (c.tag === "magus" && build.magusArcana?.includes(FLURRYING_ARM_ARCANA)
        ? FLURRYING_ARM
        : undefined);
    if (!grant) continue;
    candidates.push({
      tag: c.tag,
      level: c.level,
      ...grant,
      weapons: flurryWeaponsFor(c, own, build.soheiWeaponTrainingGroups),
    });
  }
  const source = candidates.sort(
    (a, b) => b.level - a.level || (a.style === "unchained" ? -1 : 1),
  )[0];
  if (!source) return undefined;
  const stacked = classes
    .filter((c) => {
      if (!(c.tag in FLURRY_STACKING_CLASSES)) return false;
      const stacksWith = FLURRY_STACKING_CLASSES[c.tag];
      return stacksWith === undefined || stacksWith.includes(source.tag);
    })
    .reduce((sum, c) => sum + Math.max(0, c.level), 0);
  return { ...source, level: source.level + stacked };
}

function flurryWeaponsFor(
  cls: { tag: string; level: number },
  ownArchetypes: readonly string[],
  soheiPicks: readonly string[] | undefined,
): FlurryWeapons {
  const swapped = ownArchetypes
    .map((id) => FLURRY_WEAPON_ARCHETYPES[id])
    .find((w) => w !== undefined);
  if (swapped) return swapped;
  // Sohei, Weapon Training: "A sohei may use flurry of blows and ki strike
  // with any weapon in which he has weapon training."
  if (cls.tag === "monk" && ownArchetypes.includes("monk:sohei")) {
    const trained = soheiTrainedGroups(cls.level, soheiPicks);
    if (trained.length > 0) {
      return {
        ...MONK_WEAPONS,
        groups: [...new Set([...MONK_WEAPONS.groups, ...trained])],
        restriction: "unarmed strikes, monk weapons, or weapons you have weapon training in",
      };
    }
  }
  return MONK_WEAPONS;
}

/**
 * The chained monk's base-attack-bonus substitution, as a tier swap.
 *
 * "For the purpose of these attacks, the monk's base attack bonus is equal to
 * her monk level" — for a single-classed monk that is exactly her monk levels
 * counting at the full 1/level tier instead of the class's own 3/4. Read
 * literally as a replacement of the character's WHOLE base attack bonus it
 * would make a monk 5/fighter 10 worse at flurrying than at swinging a sword,
 * which is not what a class feature does; substituting only the monk levels'
 * own contribution is the reading that leaves the printed monk table exact
 * and every multiclass case sane. Callers pass the character's per-class BAB
 * tiers with the monk entry already swapped to `"high"`, so fractional base
 * bonuses (Pathfinder Unchained) fall out for free.
 */
export const CHAINED_FLURRY_BAB_TIER: BabTier = "high";

/**
 * Resolve a character's flurry, or `undefined` at level 0.
 *
 * `flurryBab` is the character's base attack bonus recomputed with the
 * flurrying class's levels at {@link CHAINED_FLURRY_BAB_TIER} when
 * {@link FlurrySource.levelAsBab} — pass their true `bab` otherwise.
 */
export function flurryMode(opts: {
  style: FlurryStyle;
  level: number;
  bab: number;
  flurryBab: number;
  restriction?: string;
  maxExtraAttacks?: number;
}): FlurryMode | undefined {
  const { style, level, bab } = opts;
  if (level <= 0) return undefined;
  const restriction = opts.restriction ?? MONK_WEAPONS.restriction;
  const cap = (n: number) => Math.min(n, opts.maxExtraAttacks ?? n);
  if (style === "unchained") {
    return {
      style,
      level,
      bab,
      babDelta: 0,
      penalty: 0,
      extraAttacks: cap(level >= 11 ? 2 : 1),
      source: "flurry of blows",
      restriction,
    };
  }
  return {
    style,
    level,
    bab: opts.flurryBab,
    babDelta: opts.flurryBab - bab,
    penalty: CHAINED_FLURRY_PENALTY,
    extraAttacks: cap(level >= 15 ? 3 : level >= 8 ? 2 : 1),
    source: "flurry of blows",
    restriction,
  };
}

/**
 * The flurry sequence for a weapon whose normal (true-BAB) attack bonus is
 * `attackTotal`, highest first.
 *
 * The iterative steps come off the flurry's own base attack bonus, so a
 * chained monk 8 gets two steps (her monk level 8 clears the +6 threshold)
 * where her true BAB of 6 would also give two — but a chained monk 6 gets two
 * where her true BAB of 4 gives one.
 *
 * Reproduces the published columns exactly. Chained: L1 -1/-1, L6 +4/+4/-1,
 * L8 +6/+6/+1/+1, L11 +9/+9/+4/+4/-1, L15 +13/+13/+8/+8/+3/+3, L20
 * +18/+18/+13/+13/+8/+8/+3. Unchained: L1 +1/+1, L8 +8/+8/+3, L11
 * +11/+11/+11/+6/+1, L20 +20/+20/+20/+15/+10/+5.
 */
export type { FlurryMode, FlurryStyle };

export function flurrySequence(mode: FlurryMode, attackTotal: number): number[] {
  const top = attackTotal + mode.babDelta + mode.penalty;
  const steps = Math.min(4, 1 + Math.floor((mode.bab - 1) / 5));
  const base = Array.from({ length: steps }, (_, k) => top - 5 * k);
  if (mode.style === "unchained") {
    // Haste-shaped: every extra attack is at the highest bonus.
    return [...(Array<number>(mode.extraAttacks).fill(base[0]!) as number[]), ...base];
  }
  // Two-weapon-shaped: each extra attack duplicates one more of the sequence,
  // from the top down, and never more entries than the sequence has.
  const duplicated = Math.min(steps, mode.extraAttacks);
  return base.flatMap((bonus, i) => (i < duplicated ? [bonus, bonus] : [bonus]));
}

/** True when weapon `w` is on the flurry list `weapons` ({@link FlurrySource.weapons}). */
export function isFlurryWeapon(
  w: {
    group?: string;
    weaponGroups?: readonly string[];
    category?: "melee" | "ranged";
    improvised?: boolean;
  },
  weapons: FlurryWeapons,
): boolean {
  if (isUnarmedStrikeWeapon(w)) return weapons.unarmed;
  if (weapons.rangedOnly && w.category !== "ranged") return false;
  if (w.improvised && weapons.improvised) return true;
  if (weapons.weapons?.includes(normalizeWeaponGroup(w.group ?? ""))) return true;
  return (w.weaponGroups ?? []).some((g) => weapons.groups.includes(normalizeWeaponGroup(g)));
}

/** True when the natural attack line `name` ("Claw") is on the flurry list `weapons`. */
export function isFlurryNaturalAttack(name: string, weapons: FlurryWeapons): boolean {
  return weapons.naturalAttacks?.includes(name) ?? false;
}
