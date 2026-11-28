/**
 * Versatile Performance (bard, CRB p. 36; skald, ACG p. 49): each chosen
 * Perform type stands in for its two associated skills. "The bard uses his
 * total Perform skill bonus, including class skill bonus, in place of its
 * associated skill's bonus, whether or not he has ranks in that skill." The
 * bard CAN substitute, so the sheet shows whichever total is higher.
 *
 * The picks live in `build.versatilePerformance[classTag]`, in unlock order,
 * as the character's own Perform instance ids (`"prf.sing"`). Perform
 * instances are free-text labels, so the type is read off the label
 * ({@link performTypeOf}); an instance whose label names no type can't be
 * picked.
 */

import type { CharacterDoc, RefData, SkillId } from "@pf1/schema";

import { activeArchetypeSwaps } from "./archetypes.js";
import { classByTag } from "./refdata-index.js";

/** The Perform types and the skills each stands in for (CRB p. 36). */
export const PERFORM_TYPES = {
  act: { label: "Act", skills: ["blf", "dis"] },
  comedy: { label: "Comedy", skills: ["blf", "int"] },
  dance: { label: "Dance", skills: ["acr", "fly"] },
  keyboard: { label: "Keyboard Instruments", skills: ["dip", "int"] },
  oratory: { label: "Oratory", skills: ["dip", "sen"] },
  percussion: { label: "Percussion", skills: ["han", "int"] },
  sing: { label: "Sing", skills: ["blf", "sen"] },
  string: { label: "String", skills: ["blf", "dip"] },
  wind: { label: "Wind", skills: ["dip", "han"] },
} as const satisfies Record<string, { label: string; skills: readonly SkillId[] }>;

export type PerformType = keyof typeof PERFORM_TYPES;

/** Label-word stems that name each type ("singing", "string instruments", "dancer"). */
const TYPE_STEMS: readonly [string, PerformType][] = [
  ["act", "act"],
  ["comed", "comedy"],
  ["danc", "dance"],
  ["keyboard", "keyboard"],
  ["orat", "oratory"],
  ["percuss", "percussion"],
  ["sing", "sing"],
  ["string", "string"],
  ["wind", "wind"],
];

/** The Perform type a `prf.<label>` instance id names, if its label names exactly one. */
export function performTypeOf(instanceId: string): PerformType | undefined {
  if (!instanceId.startsWith("prf.")) return undefined;
  const words = instanceId.slice("prf.".length).split("-");
  const found = new Set<PerformType>();
  for (const word of words) {
    for (const [stem, type] of TYPE_STEMS) if (word.startsWith(stem)) found.add(type);
  }
  return found.size === 1 ? [...found][0] : undefined;
}

export interface VersatilePerformanceGrant {
  classTag: string;
  /** The granting class feature's `ClassFeatureGrant.uuid`, for the archetype-swap check. */
  featureUuid: string;
  /** Class levels at which each successive pick unlocks. */
  unlockLevels: readonly number[];
  /** Types this class may pick; skalds are limited to five (ACG p. 49). */
  types: readonly PerformType[];
}

const ALL_TYPES = Object.keys(PERFORM_TYPES) as PerformType[];

export const VERSATILE_PERFORMANCE_GRANTS: readonly VersatilePerformanceGrant[] = [
  {
    classTag: "bard",
    featureUuid: "Compendium.pf1.class-abilities.Item.HAqAsb5H56C6cZm3",
    unlockLevels: [2, 6, 10, 14, 18],
    types: ALL_TYPES,
  },
  {
    classTag: "skald",
    featureUuid: "Compendium.pf1.class-abilities.Item.KQeYLQvYh1QgS0XI",
    unlockLevels: [2, 7, 12, 17],
    types: ["oratory", "percussion", "sing", "string", "wind"],
  },
];

/**
 * The class's grant when the character has it right now: the class is taken,
 * its feature isn't traded away by an archetype, and at least one pick has
 * unlocked.
 */
export function activeVersatilePerformanceGrant(
  doc: CharacterDoc,
  refData: RefData,
  classTag: string,
  archetypeSwaps: ReadonlyMap<string, string> = activeArchetypeSwaps(doc, refData),
): VersatilePerformanceGrant | undefined {
  const grant = VERSATILE_PERFORMANCE_GRANTS.find((g) => g.classTag === classTag);
  if (!grant) return undefined;
  const level = doc.identity.classes.find((c) => c.tag === classTag)?.level ?? 0;
  if (level < grant.unlockLevels[0]!) return undefined;
  if (archetypeSwaps.has(grant.featureUuid)) return undefined;
  // A stale uuid after a data bump would otherwise grant to every bard silently.
  if (!classByTag(refData, classTag)?.features.some((f) => f.uuid === grant.featureUuid)) {
    return undefined;
  }
  return grant;
}

/** How many picks the class's current level has unlocked. */
export function unlockedVersatilePerformances(
  doc: CharacterDoc,
  grant: VersatilePerformanceGrant,
): number {
  const level = doc.identity.classes.find((c) => c.tag === grant.classTag)?.level ?? 0;
  return grant.unlockLevels.filter((l) => level >= l).length;
}

/** The unlocked, still-valid picks for one class: Perform instance id plus its type. */
export function activeVersatilePerformances(
  doc: CharacterDoc,
  grant: VersatilePerformanceGrant,
): { instanceId: string; type: PerformType }[] {
  const picks = (doc.build.versatilePerformance?.[grant.classTag] ?? []).slice(
    0,
    unlockedVersatilePerformances(doc, grant),
  );
  const out: { instanceId: string; type: PerformType }[] = [];
  for (const instanceId of picks) {
    if (!instanceId) continue;
    const type = performTypeOf(instanceId);
    if (type && grant.types.includes(type)) out.push({ instanceId, type });
  }
  return out;
}
