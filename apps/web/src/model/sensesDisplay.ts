/**
 * Pure, display-only helpers for the sheet's Senses strip — formatting the
 * already-derived `DerivedSense[]` from `@pf1/engine`'s `computeSenses`. No
 * game logic lives here; this only labels what the engine already resolved.
 */

import type { DerivedSense } from "@pf1/schema";

/** "Darkvision 60 ft." for a ranged sense, bare "Low-light vision" for a flag. */
export function senseChipLabel(sense: DerivedSense): string {
  return sense.range === undefined ? sense.label : `${sense.label} ${sense.range} ft.`;
}

/**
 * Source rows for a sense chip: who granted it, then any grants it supersedes,
 * struck. PF1 senses of a kind don't stack, so a player seeing "Darkvision 90
 * ft." on a half-orc should be able to find out that their racial 60 ft. is
 * the thing being overridden rather than wonder where the 90 came from. A flag
 * sense carries no range, so its rows have no detail.
 */
export function senseSources(
  sense: DerivedSense,
): { source: string; detail?: string; applied: boolean }[] {
  const row = (c: DerivedSense["components"][number]) => ({
    source: c.source,
    ...(sense.range === undefined ? {} : { detail: `${c.value} ft.` }),
    applied: c.applied,
  });
  return [
    ...sense.components.filter((c) => c.applied).map(row),
    ...sense.components.filter((c) => !c.applied).map(row),
  ];
}
