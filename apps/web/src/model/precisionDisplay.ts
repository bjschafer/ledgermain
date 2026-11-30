/**
 * Display strings for a weapon's precision riders (`ResolvedWeaponAttack.precision`,
 * derived by `@pf1/engine`'s `attachPrecisionRiders`).
 *
 * The chip carries the kind and its dice; the trigger sits beside it, and the
 * rule reminders and per-source provenance live in the tooltip.
 */

import type { PrecisionRider } from "@pf1/schema";

import { damageFormula } from "./rollFormula.js";

/** Chip text: "Sneak attack +3d6". */
export function precisionChipLabel(rider: PrecisionRider): string {
  return `${rider.label} +${rider.diceLabel}`;
}

/** One line per contributing source: "Rogue 5: 3d6", "Bushwhacker 8: 2d6 (firearms only)". */
export function precisionSourceLines(rider: PrecisionRider): string[] {
  return rider.sources.map(
    (s) => `${s.source}: ${s.dice}d${rider.die}${s.scope ? ` (${s.scope})` : ""}`,
  );
}

/**
 * The one roll for a hit that qualifies: weapon dice, static bonus, then the
 * rider's dice, so pasting it into a roller is a single roll.
 */
export function precisionRollFormula(
  weaponDice: string | undefined,
  damageBonus: number,
  rider: PrecisionRider,
): string {
  return `${damageFormula(weaponDice, damageBonus)} + ${rider.diceLabel}`;
}

/** Print-sheet line: "Sneak attack +3d6 (flanking or denied Dex)". */
export function precisionLine(riders: readonly PrecisionRider[]): string {
  return riders.map((r) => `${precisionChipLabel(r)} (${r.trigger})`).join("; ");
}
