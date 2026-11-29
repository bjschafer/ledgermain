/**
 * Sohei (Ultimate Combat p. 60) Weapon Training, clean-room from the
 * published rules: at 6th level a sohei gains weapon training in one of six
 * weapon groups, as the fighter class feature. He picks another group at 12th
 * and a third at 18th, and every later pick raises the bonus of each earlier
 * group by +1. "A sohei may use flurry of blows and ki strike with any weapon
 * in which he has weapon training."
 */

import { normalizeWeaponGroup } from "./weapon-groups.js";

/** The sohei's three Weapon Training pick levels: 6th, 12th, 18th. */
export const SOHEI_WEAPON_TRAINING_LEVELS: readonly number[] = [6, 12, 18];

/**
 * The six groups a sohei may train in, normalized to `WEAPON_GROUPS` slugs:
 * bows, crossbows, monk weapons, polearms, spears, thrown weapons.
 */
export const SOHEI_WEAPON_GROUPS: readonly string[] = [
  "bows",
  "crossbows",
  "monk",
  "polearms",
  "spears",
  "thrown",
];

/**
 * The normalized weapon groups a sohei has trained by `monkLevel`, in pick
 * order: pick index 0 unlocks at 6th level, index 1 at 12th, index 2 at 18th.
 * Empty, undefined and out-of-vocabulary picks contribute nothing; a group
 * picked twice appears once.
 */
export function soheiTrainedGroups(
  monkLevel: number,
  picks: readonly string[] | undefined,
): string[] {
  const out: string[] = [];
  for (const [tierIndex, grantLevel] of SOHEI_WEAPON_TRAINING_LEVELS.entries()) {
    const pick = picks?.[tierIndex];
    if (!pick || monkLevel < grantLevel) continue;
    const group = normalizeWeaponGroup(pick);
    if (SOHEI_WEAPON_GROUPS.includes(group) && !out.includes(group)) out.push(group);
  }
  return out;
}

/**
 * The attack/damage bonus of the pick at `tierIndex` at `monkLevel`: +1 at its
 * own grant level, +1 more each time a later pick unlocks ("as the fighter
 * class feature"). 0 before that tier's grant level or for an out-of-range
 * `tierIndex`.
 */
export function soheiWeaponTrainingBonus(monkLevel: number, tierIndex: number): number {
  const grantLevel = SOHEI_WEAPON_TRAINING_LEVELS[tierIndex];
  if (grantLevel === undefined || monkLevel < grantLevel) return 0;
  return 1 + Math.floor((monkLevel - grantLevel) / 6);
}
