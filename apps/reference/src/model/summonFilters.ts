import {
  type SummonCapability,
  type SummonSummary,
  summonSummaryMatches,
} from "../shared/summonSummary.js";
import type { SummonListEntry, SummonVariant } from "./summonLists.js";

export type SummonSummaryIndex = Readonly<Record<string, SummonSummary>>;

/**
 * The cast-time variants that can satisfy every active capability. With no
 * filter this is the printed choice unchanged; a row only renders when at
 * least one variant survives.
 */
export function matchingVariants(
  entry: SummonListEntry,
  summaries: SummonSummaryIndex,
  active: readonly SummonCapability[],
): readonly SummonVariant[] {
  const variants = entry.variants ?? [];
  if (active.length === 0) return variants;
  return variants.filter((variant) => summonSummaryMatches(summaries[variant.monsterId], active));
}

/**
 * Whether one printed row can be summoned with every active capability. A
 * cast-time choice row (an elemental) passes when any of its variants does;
 * a row with no statblock behind it never passes a filter. Every template an
 * asterisk or printed celestial/fiendish row carries grants darkvision 60 ft.
 */
export function summonEntryMatches(
  entry: SummonListEntry,
  summaries: SummonSummaryIndex,
  active: readonly SummonCapability[],
): boolean {
  if (active.length === 0) return true;
  const templateSees =
    entry.templated === true || entry.template === "celestial" || entry.template === "fiendish";
  const needed = templateSees ? active.filter((c) => c !== "darkvision") : active;
  if (needed.length === 0) return entry.monsterId !== null;
  if (entry.monsterId && summonSummaryMatches(summaries[entry.monsterId], needed)) return true;
  return matchingVariants(entry, summaries, needed).length > 0;
}

/** How many rows match the active capabilities, not counting kept rows. */
export function matchingRows(
  entries: readonly SummonListEntry[],
  summaries: SummonSummaryIndex,
  active: readonly SummonCapability[],
): number {
  if (active.length === 0) return entries.length;
  return entries.filter((entry) => summonEntryMatches(entry, summaries, active)).length;
}

/**
 * The rows a list shows: the matches, plus any row holding a kept creature
 * (the open one and the one just closed) so Change creature can return focus
 * to its row under any filter.
 */
export function visibleSummonRows(
  entries: readonly SummonListEntry[],
  summaries: SummonSummaryIndex | null,
  active: readonly SummonCapability[],
  keep: readonly (string | undefined)[],
): readonly SummonListEntry[] {
  if (summaries === null || active.length === 0) return entries;
  return entries.filter(
    (entry) =>
      [entry.monsterId, ...(entry.variants ?? []).map((v) => v.monsterId)].some(
        (id) => id !== null && keep.includes(id),
      ) || summonEntryMatches(entry, summaries, active),
  );
}
