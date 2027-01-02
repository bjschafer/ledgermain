/**
 * Permanent modifiers on a tracked familiar, companion, phantom, or eidolon
 * (`changes` on its build), typically a GM grant that belongs to the creature
 * rather than its master. `@pf1/engine` routes them through the same pipeline
 * as a buff shared with the creature.
 */
import type { Change, CharacterDoc } from "@pf1/schema";

/** The four tracked creatures, by their key under both `build` and `live`. */
export const CREATURE_KEYS = ["familiar", "animalCompanion", "phantom", "eidolon"] as const;
export type CreatureBuildKey = (typeof CREATURE_KEYS)[number];

const CREATURE_FALLBACK_NAMES: Record<CreatureBuildKey, string> = {
  familiar: "Familiar",
  animalCompanion: "Animal companion",
  phantom: "Phantom",
  eidolon: "Eidolon",
};

/** The creature's own name, or what it is when it has none. */
export function creatureName(doc: CharacterDoc, key: CreatureBuildKey): string {
  return doc.build[key]?.name || CREATURE_FALLBACK_NAMES[key];
}

/** Replace the creature's permanent modifiers. No-ops if that creature isn't tracked. */
export function setCreatureChanges(
  doc: CharacterDoc,
  key: CreatureBuildKey,
  changes: readonly Change[],
): CharacterDoc {
  const creature = doc.build[key];
  if (!creature) return doc;
  const next = { ...creature };
  if (changes.length > 0) next.changes = [...changes];
  else delete next.changes;
  return { ...doc, build: { ...doc.build, [key]: next } };
}
