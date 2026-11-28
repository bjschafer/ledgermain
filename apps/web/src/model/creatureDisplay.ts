/**
 * Pure display helper shared by the four companion-creature tracker panels
 * (`FamiliarPanel`/`CompanionPanel`/`EidolonPanel`/`PhantomPanel`) — each
 * derived creature (`DerivedFamiliar`/`DerivedCompanion`/`DerivedEidolon`/
 * `DerivedPhantom`) carries the same `abilities: Record<AbilityId, {score,
 * mod}>` shape, so the row-building logic lives here once instead of four
 * times.
 */

import type { AbilityAfflictions, AbilityId } from "@pf1/schema";

import { afflictedAbilityDisplay } from "./afflictions.js";
import { signed } from "./names.js";

const ABILITY_ORDER: readonly { id: AbilityId; label: string }[] = [
  { id: "str", label: "Str" },
  { id: "dex", label: "Dex" },
  { id: "con", label: "Con" },
  { id: "int", label: "Int" },
  { id: "wis", label: "Wis" },
  { id: "cha", label: "Cha" },
];

export interface CreatureAbilityRow {
  id: AbilityId;
  label: string;
  /** The rules score: drain lowers it, damage and penalty don't. */
  score: number;
  mod: string;
  /** The creature's afflictions on this ability, e.g. "1 damage"; absent when none. */
  afflictions?: string;
}

/** Str/Dex/Con/Int/Wis/Cha, in that fixed display order, as StatSeal-ready rows. */
export function creatureAbilityRows(
  abilities: Record<AbilityId, { score: number; mod: number }>,
  afflictions?: AbilityAfflictions,
): CreatureAbilityRow[] {
  return ABILITY_ORDER.map(({ id, label }) => {
    const ability = abilities[id];
    const afflicted = afflictedAbilityDisplay(afflictions, id, ability.score);
    const row: CreatureAbilityRow = {
      id,
      label,
      score: afflicted?.score ?? ability.score,
      mod: signed(ability.mod),
    };
    if (afflicted) row.afflictions = afflicted.tags.join(" · ");
    return row;
  });
}
