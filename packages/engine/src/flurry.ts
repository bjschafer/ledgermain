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

import type { BabTier, FlurryMode, FlurryStyle } from "@pf1/schema";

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
  /** Only a ranged weapon entry qualifies: a thrown dagger, not the same dagger in melee. */
  rangedOnly?: boolean;
  /** At-table reminder of the whole list, including what the sheet can't recognize. */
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
}

/** Class tags that grant Flurry of Blows, and which of the two features they grant. */
const FLURRY_CLASSES: Readonly<Record<string, FlurryGrant>> = {
  monk: { style: "chained", levelAsBab: true },
  monkUnchained: { style: "unchained", levelAsBab: false },
};

/**
 * Archetypes granting the (chained) monk's Flurry of Blows to a class without
 * one, at that class's level. Sacred fist (Advanced Class Guide): "the sacred
 * fist's attack bonus from warpriest levels does not count as his warpriest
 * level", so the extra attacks and penalty apply but BAB stays the real one.
 */
const FLURRY_GRANTING_ARCHETYPES: Readonly<Record<string, FlurryGrant>> = {
  "warpriest:sacred-fist": { style: "chained", levelAsBab: false },
};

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
  // Improvised weapons have no catalog entry to recognize, so only the
  // unarmed strike carries a line; monk weapons are excluded outright.
  "monk:monk-of-the-empty-hand": {
    unarmed: true,
    groups: [],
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
    restriction:
      "shifter claws, club, dagger, dart, quarterstaff, sickle, shortspear, sling, or spear",
  },
};

/** The class driving a character's flurry, and what it flurries with. */
export interface FlurrySource {
  tag: string;
  style: FlurryStyle;
  level: number;
  /** This class's levels count at {@link CHAINED_FLURRY_BAB_TIER} for the flurry. */
  levelAsBab: boolean;
  weapons: FlurryWeapons;
}

/**
 * Which class drives a character's flurry, or `undefined` for a character
 * with none: no monk levels, no archetype granting one, or an archetype that
 * replaced it. `archetypeIds` are `build.archetypes`, each `<classTag>:<slug>`.
 * A character with two flurrying classes (two monks, or a monk/sacred fist,
 * neither of which stacks with the other) flurries off whichever has more
 * levels, unchained winning a tie.
 */
export function flurryClass(
  classes: readonly { tag: string; level: number }[],
  archetypeIds: readonly string[],
): FlurrySource | undefined {
  const candidates: FlurrySource[] = [];
  for (const c of classes) {
    if (c.level <= 0) continue;
    const own = archetypeIds.filter((id) => id.startsWith(`${c.tag}:`));
    if (own.some((id) => FLURRY_REPLACING_ARCHETYPES.has(id))) continue;
    const grant =
      FLURRY_CLASSES[c.tag] ??
      own.map((id) => FLURRY_GRANTING_ARCHETYPES[id]).find((g) => g !== undefined);
    if (!grant) continue;
    const weapons =
      own.map((id) => FLURRY_WEAPON_ARCHETYPES[id]).find((w) => w !== undefined) ?? MONK_WEAPONS;
    candidates.push({ tag: c.tag, level: c.level, ...grant, weapons });
  }
  return candidates.sort((a, b) => b.level - a.level || (a.style === "unchained" ? -1 : 1))[0];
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
}): FlurryMode | undefined {
  const { style, level, bab } = opts;
  if (level <= 0) return undefined;
  const restriction = opts.restriction ?? MONK_WEAPONS.restriction;
  if (style === "unchained") {
    return {
      style,
      level,
      bab,
      babDelta: 0,
      penalty: 0,
      extraAttacks: level >= 11 ? 2 : 1,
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
    extraAttacks: level >= 15 ? 3 : level >= 8 ? 2 : 1,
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
  w: { group?: string; weaponGroups?: readonly string[]; category?: "melee" | "ranged" },
  weapons: FlurryWeapons,
): boolean {
  if (isUnarmedStrikeWeapon(w)) return weapons.unarmed;
  if (weapons.rangedOnly && w.category !== "ranged") return false;
  if (weapons.weapons?.includes(normalizeWeaponGroup(w.group ?? ""))) return true;
  return (w.weaponGroups ?? []).some((g) => weapons.groups.includes(normalizeWeaponGroup(g)));
}
