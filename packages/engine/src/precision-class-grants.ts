/**
 * Sneak attack and studied strike dice by class, as `precision.*` Changes for
 * `CLASS_FEATURE_CHANGE_PATCHES`. Keys are `"<classTag>:<feature name>"`
 * because "Sneak Attack" is shared by dozens of bearers with different
 * schedules. `@class.unlevel` is that class's level for class features.
 *
 * Left out because the vendored text gives no starting amount or the feature
 * is a pick, not a grant: Daggermark Poisoner, Low Templar, Halfling
 * Opportunist, Shackles Pirate, and the Pathfinder Field Agent training.
 * Hidden strike reads the vigilante specialization, so
 * `precision-damage.ts` adds it directly.
 */
import type { Change } from "@pf1/schema";

const sneak = (formula: string): Change[] => [
  { formula, target: "precision.sneakAttack", type: "untyped" },
];

/** Rogue and ninja: 1d6 at 1st, +1d6 every other level (CRB p. 68). */
const EVERY_OTHER_LEVEL = "floor((@class.unlevel + 1) / 2)";

export const PRECISION_CLASS_PATCHES: Readonly<Record<string, readonly Change[]>> = {
  "rogue:Sneak Attack": sneak(EVERY_OTHER_LEVEL),
  "ninja:Sneak Attack": sneak(EVERY_OTHER_LEVEL),
  "rogueUnchained:Sneak Attack (UC)": sneak(EVERY_OTHER_LEVEL),
  // Slayer: 1d6 at 3rd, +1d6 every 3 levels (ACG).
  "slayer:Sneak Attack (SLA)": sneak("floor(@class.unlevel / 3)"),
  // CRB: +1d6 at 2nd and every other level to +5d6 at 10th.
  "arcaneTrickster:Sneak Attack (Arcane Trickster)": sneak("floor(@class.unlevel / 2)"),
  // CRB: +1d6 at 1st, then at 3rd, 5th, 7th and 9th.
  "assassin:Sneak Attack (Assassin)": sneak(EVERY_OTHER_LEVEL),
  // ACG: 1d6 at 4th, +1d6 every 2 levels to 9d6 at 20th; melee hits only.
  "investigator:Studied Strike": [
    {
      formula: "min(9, floor((@class.unlevel - 4) / 2) + 1)",
      target: "precision.studiedStrike.melee",
      type: "untyped",
    },
  ],
  // Prestige classes, each from its own class feature text.
  "aspisAgent:Sneak Attack": sneak("1 + gte(@class.unlevel, 6) + gte(@class.unlevel, 9)"),
  "bellflowerTiller:Sneak Attack": sneak("1 + floor((@class.unlevel - 3) / 3)"),
  "crimsonTemplar:Sneak Attack": sneak("1 + floor((@class.unlevel - 2) / 3)"),
  "grayGardener:Sneak Attack": sneak("1 + floor(@class.unlevel / 4)"),
  "innerSeaPirate:Sneak Attack": sneak("1 + floor((@class.unlevel - 4) / 3)"),
  "lionBlade:Sneak Attack": sneak("1 + gte(@class.unlevel, 6) + gte(@class.unlevel, 10)"),
  "masterSpy:Sneak Attack": sneak("floor((@class.unlevel + 2) / 3)"),
  "redMantisAssassin:Sneak Attack": sneak("1 + floor((@class.unlevel - 1) / 3)"),
  "roseWarden:Sneak Attack": sneak("max(1, floor(@class.unlevel / 2))"),
  "sleeplessDetective:Sneak Attack": sneak("1 + floor((@class.unlevel - 1) / 3)"),
  "twilightTalon:Sneak Attack": sneak("1 + floor((@class.unlevel - 1) / 3)"),
  "westcrownDevil:Sneak Attack": sneak("1 + gte(@class.unlevel, 6) + gte(@class.unlevel, 9)"),
};
