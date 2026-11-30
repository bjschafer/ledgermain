/**
 * A class's level for its class features: its own level plus the levels a
 * prestige class adds through an aligned-class option. Every level-keyed
 * class feature (grant gating, `@class.level`, sneak attack dice, talent and
 * hex counts, companion level, spellcasting) reads this; Hit Dice, BAB, saves,
 * skill ranks, favored class bonuses, character level and class-level
 * prerequisites read the raw `identity.classes` level.
 *
 * Doc-only on purpose: the schedules below are transcribed here rather than
 * carried on `RefData` so the many feature reads across the engine and the
 * web model can call it without threading `refData` through.
 */
import type { CharacterDoc } from "@pf1/schema";

export interface ClassFeatureAdvancement {
  /** The class option as printed. */
  readonly option: string;
  /** Prestige-class levels at which the chosen class gains a level of class features. */
  readonly levels: readonly number[];
}

/**
 * Prestige classes that grant "the class features of an additional level" in
 * a class the character had before entering, keyed by prestige tag. The
 * prestige class keeps its own Hit Dice, BAB, saves and skill ranks. The
 * chosen class is stored in `build.classFeatureAdvancement`.
 */
export const CLASS_FEATURE_ADVANCEMENT: Readonly<Record<string, ClassFeatureAdvancement>> = {
  // Pathfinder #144 p. 76: 2nd level and every 2 levels thereafter.
  mortalUsher: { option: "Mortal Talents", levels: [2, 4, 6, 8, 10] },
  // Aligned Class: one level at 2nd, then at 4th, 6th, 8th and 10th.
  chernasardoWarden: { option: "Aligned Class", levels: [2, 4, 6, 8, 10] },
  // Aligned Class: "adding every evangelist level beyond 1st to her aligned class".
  evangelist: { option: "Aligned Class", levels: [2, 3, 4, 5, 6, 7, 8, 9, 10] },
};

function ownLevel(doc: CharacterDoc, tag: string): number {
  return doc.identity.classes.find((c) => c.tag === tag)?.level ?? 0;
}

/**
 * Levels of class features `tag` gains from aligned-class prestige classes
 * whose stored choice names it. A choice naming the prestige class itself, or
 * a class the character doesn't have, adds nothing.
 */
function classFeatureLevelBonus(doc: CharacterDoc, tag: string): number {
  if (ownLevel(doc, tag) === 0) return 0;
  let bonus = 0;
  for (const [prestigeTag, choice] of Object.entries(doc.build.classFeatureAdvancement ?? {})) {
    if (choice !== tag || prestigeTag === tag) continue;
    const advancement = CLASS_FEATURE_ADVANCEMENT[prestigeTag];
    if (!advancement) continue;
    const prestigeLevel = ownLevel(doc, prestigeTag);
    bonus += advancement.levels.filter((level) => level <= prestigeLevel).length;
  }
  return bonus;
}

/**
 * `tag`'s level for class features, clamped to 20; 0 for a class the
 * character doesn't have.
 */
export function classFeatureLevel(doc: CharacterDoc, tag: string): number {
  const own = ownLevel(doc, tag);
  if (own === 0) return 0;
  return Math.min(20, own + classFeatureLevelBonus(doc, tag));
}

/**
 * `identity.classes` with each level read through `classFeatureLevel`, for
 * loops that gate class features by level.
 */
export function featureClasses(doc: CharacterDoc): CharacterDoc["identity"]["classes"] {
  return doc.identity.classes.map((c) => ({ ...c, level: classFeatureLevel(doc, c.tag) }));
}

/**
 * Classes `prestigeTag`'s aligned-class option may name: every other class on
 * the character. Empty for a class without one.
 */
export function classFeatureAdvancementTargets(doc: CharacterDoc, prestigeTag: string): string[] {
  if (!CLASS_FEATURE_ADVANCEMENT[prestigeTag]) return [];
  return doc.identity.classes.filter((c) => c.tag !== prestigeTag && c.level > 0).map((c) => c.tag);
}
