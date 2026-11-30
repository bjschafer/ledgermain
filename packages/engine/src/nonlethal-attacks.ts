/**
 * Nonlethal attacks: which damage mode a weapon line deals and what it costs
 * (CRB, Combat, "Nonlethal Damage").
 *
 * A weapon that deals lethal damage can deal nonlethal instead at -4 on the
 * attack roll; a weapon that deals nonlethal damage (sap, whip, an unarmed
 * strike without Improved Unarmed Strike) can deal lethal instead at -4.
 * Improved Unarmed Strike lets an unarmed strike deal either with no penalty.
 * Every waiver the vendored text offers removes the lethal-to-nonlethal
 * penalty only; none touches the reverse.
 *
 * The player's choice is `live.damageModeSwitched` (weapon names switched off
 * their usual mode). This module turns it plus the weapon's own nature into
 * the mode, the penalty and its waiver, and shifts a Softstrike monk's
 * unarmed die with the mode.
 */

import type { CharacterDoc, RefData, SizeId, WeaponInstance } from "@pf1/schema";

import { classFeatureLevel } from "./class-feature-level.js";
import { characterFeatSlugs, featNameSlug } from "./feat-effects.js";
import { unarmedDamageDie } from "./tables.js";
import { isUnarmedStrikeWeapon } from "./weapon-groups.js";

/** The attack penalty for dealing the mode the weapon isn't made for. */
export const NONLETHAL_SWITCH_PENALTY = -4;

type WaiverScope =
  | { kind: "all" }
  | { kind: "bludgeoning" }
  | { kind: "groups"; groups: readonly string[] };

type NonlethalWaiver = { source: string; scope: WaiverScope; damageBonus?: number } & (
  | { kind: "feat"; slug: string }
  | { kind: "racialTrait"; id: string }
  | { kind: "class"; classTag: string; archetypeId: string; minLevel: number }
);

const ALL: WaiverScope = { kind: "all" };

/** Features that remove the -4 for dealing nonlethal damage with a lethal weapon. */
const NONLETHAL_WAIVERS: readonly NonlethalWaiver[] = [
  // Bludgeoner: "no penalty on attack rolls for using a lethal bludgeoning
  // weapon to deal nonlethal damage."
  { kind: "feat", slug: "bludgeoner", source: "Bludgeoner", scope: { kind: "bludgeoning" } },
  // Strix Cautious Brawler: "+1 racial bonus on damage rolls when dealing
  // nonlethal damage and take no attack penalty when dealing nonlethal damage
  // with a lethal weapon."
  {
    kind: "racialTrait",
    id: "GvDRYlMwK8yy6Wlj",
    source: "Cautious Brawler",
    scope: ALL,
    damageBonus: 1,
  },
  // Buccaneer Hilt Bash: "a weapon that normally deals lethal damage to deal
  // nonlethal damage with no penalty on his attack roll."
  {
    kind: "class",
    classTag: "bard",
    archetypeId: "bard:buccaneer",
    minLevel: 1,
    source: "Hilt Bash",
    scope: ALL,
  },
  {
    kind: "class",
    classTag: "gunslinger",
    archetypeId: "gunslinger:buccaneer",
    minLevel: 1,
    source: "Hilt Bash",
    scope: ALL,
  },
  // Softstrike monk Feather Touch: "does not take the normal -4 penalty on
  // attack rolls for using a lethal weapon to deal nonlethal damage."
  {
    kind: "class",
    classTag: "monk",
    archetypeId: "monk:softstrike-monk",
    minLevel: 1,
    source: "Feather Touch",
    scope: ALL,
  },
  {
    kind: "class",
    classTag: "monkUnchained",
    archetypeId: "monkUnchained:softstrike-monk",
    minLevel: 1,
    source: "Feather Touch",
    scope: ALL,
  },
  // Ironbound sword Merciful Combatant: "any weapon to deal nonlethal damage
  // without taking the normal -4 penalty on attack rolls."
  {
    kind: "class",
    classTag: "samurai",
    archetypeId: "samurai:ironbound-sword",
    minLevel: 3,
    source: "Merciful Combatant",
    scope: ALL,
  },
  // Butterfly blade Butterfly's Kiss: "deal nonlethal damage with butterfly
  // swords ... without taking a penalty on attack rolls."
  {
    kind: "class",
    classTag: "slayer",
    archetypeId: "slayer:butterfly-blade",
    minLevel: 1,
    source: "Butterfly's Kiss",
    scope: { kind: "groups", groups: ["butterfly-sword"] },
  },
];

function scopeCovers(scope: WaiverScope, w: WeaponInstance, refData: RefData): boolean {
  switch (scope.kind) {
    case "all":
      return true;
    case "bludgeoning": {
      const ref = w.weaponId ? refData.weapons[w.weaponId] : undefined;
      return (ref?.damageTypes ?? []).includes("bludgeoning");
    }
    case "groups":
      return [w.group, ...(w.weaponGroups ?? [])].some(
        (tag) => !!tag && scope.groups.includes(featNameSlug(tag)),
      );
  }
}

/** Waivers the character holds, in table order. */
function heldWaivers(doc: CharacterDoc, refData: RefData): NonlethalWaiver[] {
  const feats = new Set(characterFeatSlugs(doc, refData));
  const archetypes = doc.build.archetypes ?? [];
  const raceName = refData.races[doc.identity.race]?.name;
  const racialIds = doc.build.vendoredRacialTraits ?? [];
  return NONLETHAL_WAIVERS.filter((waiver) => {
    switch (waiver.kind) {
      case "feat":
        return feats.has(waiver.slug);
      case "racialTrait":
        return (
          racialIds.includes(waiver.id) &&
          !!raceName &&
          !!refData.racialTraits[waiver.id]?.race.includes(raceName)
        );
      case "class":
        return (
          archetypes.includes(waiver.archetypeId) &&
          classFeatureLevel(doc, waiver.classTag) >= waiver.minLevel
        );
    }
  });
}

/** What dealing one damage mode with a weapon costs. */
export interface DamageModeOutcome {
  nonlethal: boolean;
  /** Attack penalty: 0 or {@link NONLETHAL_SWITCH_PENALTY}. */
  penalty: number;
  /** The feature that removes the penalty this mode would otherwise carry. */
  waivedBy?: string;
}

/** A weapon line's current damage mode and what flipping it would do. */
export interface WeaponDamageMode {
  current: DamageModeOutcome;
  flipped: DamageModeOutcome;
  /** Extra damage while this line deals nonlethal damage (Cautious Brawler). */
  nonlethalDamageBonus?: { source: string; value: number };
}

/** True when `w` deals nonlethal damage unless the wielder pays to switch. */
function nonlethalByNature(doc: CharacterDoc, refData: RefData, w: WeaponInstance): boolean {
  if (isUnarmedStrikeWeapon(w)) {
    return !characterFeatSlugs(doc, refData).includes("improved-unarmed-strike");
  }
  return w.nonlethal === true;
}

/**
 * The damage mode of weapon `w`'s line: what it deals now (the usual mode,
 * flipped when `live.damageModeSwitched` names it) and what flipping would do.
 */
export function weaponDamageMode(
  doc: CharacterDoc,
  refData: RefData,
  w: WeaponInstance,
): WeaponDamageMode {
  const usualNonlethal = nonlethalByNature(doc, refData, w);
  const unarmedFree = isUnarmedStrikeWeapon(w) && !usualNonlethal;
  const waivers = heldWaivers(doc, refData);

  const outcome = (nonlethal: boolean): DamageModeOutcome => {
    if (nonlethal === usualNonlethal) return { nonlethal, penalty: 0 };
    if (unarmedFree) return { nonlethal, penalty: 0, waivedBy: "Improved Unarmed Strike" };
    if (nonlethal) {
      const waiver = waivers.find((x) => scopeCovers(x.scope, w, refData));
      if (waiver) return { nonlethal, penalty: 0, waivedBy: waiver.source };
    }
    return { nonlethal, penalty: NONLETHAL_SWITCH_PENALTY };
  };

  const switched = (doc.live.damageModeSwitched ?? []).includes(w.name);
  const current = outcome(usualNonlethal !== switched);
  const bonus = waivers.find((x) => x.damageBonus !== undefined);
  return {
    current,
    flipped: outcome(!current.nonlethal),
    ...(current.nonlethal && bonus
      ? { nonlethalDamageBonus: { source: bonus.source, value: bonus.damageBonus! } }
      : {}),
  };
}

/** Class tags whose levels feed the monk/brawler unarmed damage table. */
const UNARMED_DIE_CLASSES = ["monk", "monkUnchained", "brawler"] as const;

/** Softstrike monk Nonlethal Strikes: monk level +4 dealing nonlethal, -4 (minimum 1st) lethal. */
const SOFTSTRIKE_ARCHETYPES: Readonly<Record<string, string>> = {
  monk: "monk:softstrike-monk",
  monkUnchained: "monkUnchained:softstrike-monk",
};
const SOFTSTRIKE_SHIFT = 4;

/**
 * The effective unarmed-die level for `nonlethal` damage: the best of the
 * monk/brawler levels, each Softstrike monk level shifted by Nonlethal
 * Strikes. `undefined` when the character has no such level.
 */
function unarmedDieLevel(doc: CharacterDoc, nonlethal: boolean | undefined): number | undefined {
  const archetypes = doc.build.archetypes ?? [];
  let best: number | undefined;
  for (const tag of UNARMED_DIE_CLASSES) {
    const level = classFeatureLevel(doc, tag);
    if (level <= 0) continue;
    const softstrike = SOFTSTRIKE_ARCHETYPES[tag];
    const shifted =
      nonlethal !== undefined && softstrike && archetypes.includes(softstrike)
        ? Math.max(1, level + (nonlethal ? SOFTSTRIKE_SHIFT : -SOFTSTRIKE_SHIFT))
        : level;
    if (best === undefined || shifted > best) best = shifted;
  }
  return best;
}

/**
 * An unarmed strike's damage die when the line deals `nonlethal` damage:
 * Softstrike monks read the table at a shifted level. `undefined` when
 * Nonlethal Strikes doesn't apply, the stored die isn't the table's die for
 * the unshifted level (a hand-entered die is left alone), or the shift lands
 * on the same die.
 */
export function softstrikeUnarmedDie(
  doc: CharacterDoc,
  w: WeaponInstance,
  baseSize: SizeId,
  nonlethal: boolean,
): string | undefined {
  if (!isUnarmedStrikeWeapon(w) || !w.damageDice) return undefined;
  if ((w.damageDiceSize ?? baseSize) !== baseSize) return undefined;
  const plain = unarmedDieLevel(doc, undefined);
  const shifted = unarmedDieLevel(doc, nonlethal);
  if (plain === undefined || shifted === undefined || plain === shifted) return undefined;
  const stored = w.damageDice.trim().toLowerCase();
  if (stored !== unarmedDamageDie(plain, baseSize).dieLabel) return undefined;
  const die = unarmedDamageDie(shifted, baseSize).dieLabel;
  return die === stored ? undefined : die;
}

/**
 * The Unarmed Strike class-feature detail for a Softstrike monk: the plain
 * die followed by the nonlethal and lethal dice Nonlethal Strikes gives.
 * `undefined` for anyone else.
 */
export function softstrikeUnarmedDetail(
  doc: CharacterDoc,
  classTag: string,
  level: number,
  size: SizeId,
): string | undefined {
  const archetype = SOFTSTRIKE_ARCHETYPES[classTag];
  if (!archetype || !(doc.build.archetypes ?? []).includes(archetype)) return undefined;
  const die = (n: number) => unarmedDamageDie(n, size).dieLabel;
  const nonlethal = die(level + SOFTSTRIKE_SHIFT);
  const lethal = die(Math.max(1, level - SOFTSTRIKE_SHIFT));
  return `${die(level)} (${nonlethal} nonlethal, ${lethal} lethal)`;
}
