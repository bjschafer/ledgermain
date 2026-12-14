import {
  SUMMON_ALT_LISTS,
  SUMMON_LISTS,
  type SummonAltList,
  type SummonListEntry,
  type SummonSpell,
} from "./summonLists.js";

/**
 * What the summon page should do with the viewport when the selected creature
 * changes. `prev` is the creature the page last showed (`null` on first
 * render, `undefined` for none), `next` the one the URL names now.
 *
 * Only a different creature, or arriving with one, brings the result into
 * view; clearing it hands the reader back to the list row they came from.
 * Everything else, a feat or condition toggle, a caster level keystroke, a
 * template pick, leaves `prev === next` and must not move the page.
 */
export type SummonScrollAction = "reveal-creature" | "restore-list" | "none";

export function summonScrollAction(
  prev: string | null | undefined,
  next: string | undefined,
): SummonScrollAction {
  if (next !== undefined) return prev === next ? "none" : "reveal-creature";
  return typeof prev === "string" ? "restore-list" : "none";
}

/**
 * Lower-level tiers (below `level`) whose rows include `creatureId`, counting
 * the standard list and every unlocked alignment list. These are the folded
 * `<details>` sections that must be open for the selected row to be visible.
 */
export function lowerTiersHolding(
  spell: SummonSpell,
  level: number,
  creatureId: string,
  altLists: readonly SummonAltList[],
): number[] {
  const holds = (entries: readonly SummonListEntry[]) =>
    entries.some(
      (entry) =>
        entry.monsterId === creatureId || entry.variants?.some((v) => v.monsterId === creatureId),
    );
  const tiers: number[] = [];
  for (let lvl = level - 1; lvl >= 1; lvl--) {
    if (
      holds(SUMMON_LISTS[spell][lvl] ?? []) ||
      altLists.some((key) => holds(SUMMON_ALT_LISTS[key].levels[lvl] ?? []))
    ) {
      tiers.push(lvl);
    }
  }
  return tiers;
}

/**
 * A row printed with the celestial/fiendish asterisk needs a template chosen
 * by the reader (alignment decides, and the page never guesses). The template
 * editor stays open until one is picked; a row with its own printed template
 * has nothing to choose.
 */
export function templateChoiceUnresolved(input: {
  templated: boolean;
  forced: boolean;
  picked: boolean;
  optionCount: number;
}): boolean {
  return input.templated && !input.forced && !input.picked && input.optionCount > 0;
}

export type SummonCreatureStatus = "loading" | "missing" | "error" | "ready";
